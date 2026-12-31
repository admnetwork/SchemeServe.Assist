// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { jobIdOf, jobIdsOf, summariesOf, withoutSummaries } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import type { BundleKind, Manifest } from "../../domain/bundle/types";
import { EXPORT_TEXT, NO_CUT, slowDownText, unexpectedReason, useExport } from "./useExport";

// Slice 7 Task 2: the end states of an export. Synthetic data only.

const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" };
const LIVE = "https://api.schemeserve.com";
const SCHEME_ID = 55;

type Json = Record<string, unknown>;

function liveSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useExport", () => {
  it("ends in a failed state, with no file, when the session ends during the reads", async () => {
    const api = fakeFetch(() => json(401, { error: "synthetic" }));
    const onSessionEnded = vi.fn();
    const download = vi.fn();
    const { result } = renderHook(() => useExport({ session: liveSession(), fetch: api.fetch, onSessionEnded, download }));
    await act(async () => {
      await result.current.read(55, "saved");
    });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    expect(result.current.stateFor(55)).toEqual({ status: "failed", reason: EXPORT_TEXT.sessionEnded });
    expect(download).not.toHaveBeenCalled();
  });
});

// SchemeServe returns 429 on a burst of rule reads. The export waits and reads again. Synthetic data only.
describe("useExport and 429", () => {
  function page(items: unknown[]) {
    return { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
  }

  // A rule that tests lookup 3302 and includes endorsement END5, in the shape of GET /rules/{id}.
  function rawRule(ruleId: number): Json {
    return {
      schemeId: SCHEME_ID,
      insurerId: 0,
      enabled: true,
      priority: ruleId,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      ruleId,
      masterAccountId: 7,
      conditions: [
        {
          conditionTypeId: 4,
          operator: "In_File",
          testValue: "3302",
          conditionId: ruleId + 1000,
          conditionTypeName: "Get Answer",
          parameters: [{ name: "QuestionName", value: "ShopType", parameterValueId: ruleId + 2000 }],
        },
      ],
      actions: [
        {
          actionTypeId: 3,
          actionId: ruleId + 4000,
          actionTypeName: "Include Endorsement",
          parameters: [{ name: "EndorsementValue", value: "END5", parameterValueId: ruleId + 5000 }],
        },
      ],
    };
  }

  const RULE_IDS = Array.from({ length: 9 }, (_, index) => 4001 + index);

  function tooMany(retryAfter?: string): Response {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (retryAfter !== undefined) headers["retry-after"] = retryAfter;
    return new Response(JSON.stringify({ error: "synthetic" }), { status: 429, headers });
  }

  // Each route answers 200. A route in `limited` answers 429 for its first `count` calls.
  // A route in `held` answers its first call with the given promise.
  function routes(
    limited: Record<string, { count: number; retryAfter?: string }> = {},
    held: Record<string, Promise<Response>> = {},
    replaced: Record<string, FetchHandler> = {},
  ) {
    const table: Record<string, FetchHandler> = {
      [`${LIVE}/schemes/${SCHEME_ID}`]: () =>
        json(200, { schemeId: SCHEME_ID, name: "Synthetic shop", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [5] }),
      [`${LIVE}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }),
      [`${LIVE}/insurers/`]: () =>
        json(200, page([{ insurerId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null, masterAccountId: 7, logoPath: null }])),
      [`${LIVE}/datalookups/`]: () => json(200, page([{ dataLookupId: 3302, displayName: "Postcodes" }])),
      [`${LIVE}/documenttemplates/`]: () => json(200, page([])),
      [`${LIVE}/rules/`]: () => json(200, RULE_IDS.map(rawRule)),
      [`${LIVE}/endorsements/`]: () =>
        json(200, page([{ schemeId: SCHEME_ID, insurerId: 5, title: "Title END5", body: "Synthetic body", type: "Conditions", identifier: "END5", endorsementLibId: 2201, orderByField: 0, masterAccountId: 7 }])),
      [`${LIVE}/datalookups/3302`]: () =>
        json(200, {
          dataLookupId: 3302,
          displayName: "Postcodes",
          organiseDirectory: null,
          columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
          rows: [{ rowNumber: 1, items: ["ZZ1"] }],
          rowCount: 1,
        }),
    };
    for (const id of RULE_IDS) table[`${LIVE}/rules/${id}`] = () => json(200, rawRule(id));
    Object.assign(table, replaced);
    const seen = new Map<string, number>();
    // Reads in flight, the most at one time, and the time of each rule read.
    const flight = { now: 0, most: 0, ruleTimes: [] as number[], times: [] as number[] };
    const fake = fakeFetch(async (url, init) => {
      const parsed = new URL(url);
      const key = parsed.origin + parsed.pathname;
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      flight.times.push(Date.now());
      if (/\/rules\/\d+$/.test(key)) flight.ruleTimes.push(Date.now());
      if (count === 1 && held[key] !== undefined) return held[key];
      flight.now += 1;
      flight.most = Math.max(flight.most, flight.now);
      await Promise.resolve();
      await Promise.resolve();
      flight.now -= 1;
      const limit = limited[key];
      if (limit !== undefined && count <= limit.count) return tooMany(limit.retryAfter);
      const handler = table[key];
      return handler ? handler(url, init) : json(404, { error: "not_found" });
    });
    const callsTo = (url: string) => fake.calls.filter((call) => call.url === url).length;
    return { fake, flight, callsTo };
  }

  function renderExport(fetch: ReturnType<typeof routes>["fake"]["fetch"]) {
    // One session for the life of the hook, as in the page. The read queue belongs to the session.
    const session = liveSession();
    return renderHook(() => useExport({ session, fetch, onSessionEnded: vi.fn(), download: vi.fn() }));
  }

  const KINDS: BundleKind[] = ["question-set", "rules", "endorsements", "lookups"];

  it("waits after a 429 on a rule read, reads the rule again, and reaches the plan", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4002`]: { count: 1 } });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    const state = result.current.stateFor(SCHEME_ID);
    expect(state.status).toBe("ready");
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(2);
    if (state.status === "ready") expect(state.plan.sources.find((source) => source.id === "export-rules")?.size).toEqual({ rules: RULE_IDS.length });
  });

  it("shows the wait of the Retry-After header in the progress text, and keeps the count of rules", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4002`]: { count: 1, retryAfter: "8" } });
    const { result } = renderExport(api.fake.fetch);
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.read(SCHEME_ID, "saved", KINDS);
      // Six reads come before the rules, 1 second apart. Rule 4001 goes at 6 seconds, and rule 4002 at 7 seconds.
      await vi.advanceTimersByTimeAsync(7100);
    });
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(1);
    expect(result.current.stateFor(SCHEME_ID)).toEqual({
      status: "reading",
      progress: `Assist read 1 of ${RULE_IDS.length} rules.`,
      count: { done: 1, total: RULE_IDS.length },
      wait: "SchemeServe asked Assist to send fewer reads. Assist waits 8 seconds, then reads again. This is retry 1 of 6.",
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7800);
    });
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(1);
    await act(async () => {
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(2);
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
  });

  it("fails with the rules text after the last try", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4002`]: { count: 1000 } });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID)).toEqual({ status: "failed", reason: `${EXPORT_TEXT.rulesUnreadable} SchemeServe returned status 429.` });
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(7);
  });

  it("sends one read at a time, with a pause of 1 second between rule reads", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4001`]: { count: 1 } });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
    for (const id of RULE_IDS) expect(api.callsTo(`${LIVE}/rules/${id}`)).toBe(id === 4001 ? 2 : 1);
    expect(api.flight.most).toBe(1);
    const gaps = api.flight.ruleTimes.slice(1).map((time, index) => time - api.flight.ruleTimes[index]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1000);
  });

  // Slice 14 Task 13: each read of an export is one usage job.
  describe("the job of an export", () => {
    async function readNow(result: ReturnType<typeof renderExport>["result"]) {
      await act(async () => {
        const pending = result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.runAllTimersAsync();
        await pending;
      });
    }

    it("has one id on each read, and ends as confirmed when the file is made", async () => {
      vi.useFakeTimers();
      const { fake } = routes();
      const { result } = renderExport(fake.fetch);
      await readNow(result);
      expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
      expect(summariesOf(fake)).toEqual([]);
      await act(() => result.current.download(SCHEME_ID, "zip", false));
      await act(() => result.current.download(SCHEME_ID, "zip", false));
      const [summary] = summariesOf(fake);
      expect(summariesOf(fake)).toHaveLength(1);
      expect(summary).toMatchObject({ workflow: "export", outcome: "confirmed" });
      expect(new Set(jobIdsOf(fake.calls))).toEqual(new Set([summary!.jobId]));
      // No read of an export goes to ReportsApi, because Core uses the id of the job there as the id of a report.
      expect(fake.calls.filter((call) => call.url.includes("/reports"))).toEqual([]);
    });

    it("ends as failed when a read fails", async () => {
      vi.useFakeTimers();
      const { fake } = routes({}, {}, { [`${LIVE}/rules/4002`]: () => json(403, {}) });
      const { result } = renderExport(fake.fetch);
      await readNow(result);
      expect(summariesOf(fake)).toMatchObject([{ workflow: "export", outcome: "failed", jobId: jobIdOf(fake.calls[0]!) }]);
    });

    it("ends as not confirmed when a new read replaces it, and a late read keeps the id of its own job", async () => {
      vi.useFakeTimers();
      const held = deferred<Response>();
      const { fake } = routes({}, { [`${LIVE}/schemes/${SCHEME_ID}`]: held.promise });
      const { result } = renderExport(fake.fetch);
      await act(async () => {
        const first = result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.advanceTimersByTimeAsync(10);
        const second = result.current.read(SCHEME_ID, "saved", KINDS);
        held.resolve(json(200, {}));
        await vi.runAllTimersAsync();
        await Promise.all([first, second]);
      });
      const first = jobIdOf(fake.calls[0]!);
      expect(first).toBeDefined();
      expect(summariesOf(fake)).toMatchObject([{ outcome: "not-confirmed", jobId: first }]);
      // The first run sent its one read. Each later read is of the second job.
      const later = new Set(jobIdsOf(fake.calls).slice(1));
      expect(later.size).toBe(1);
      expect(later.has(first)).toBe(false);
      window.dispatchEvent(new Event("pagehide"));
      expect(summariesOf(fake)[1]).toMatchObject({ outcome: "abandoned", jobId: [...later][0] });
    });
  });

  it("stops the wait and sends nothing more when the run is dropped", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4002`]: { count: 1000, retryAfter: "30" } });
    const { result, unmount } = renderExport(api.fake.fetch);
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(api.callsTo(`${LIVE}/rules/4002`)).toBe(1);
    // The summary of the usage job goes to the Worker, not to SchemeServe.
    const reads = () => withoutSummaries(api.fake.calls).length;
    const sent = reads();
    unmount();
    await vi.advanceTimersByTimeAsync(500);
    await pending;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(reads()).toBe(sent);
  });

  it("waits after a 429 on the endorsement library and on a lookup page, and reaches the plan", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/endorsements/`]: { count: 1 }, [`${LIVE}/datalookups/3302`]: { count: 2 } });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
    expect(api.callsTo(`${LIVE}/datalookups/3302?Skip=0&Size=250000&SortDirection=ASC`)).toBe(3);
  });

  it("goes on after a 403 on a lookup, and lists the lookup as unmoved in the plan", async () => {
    vi.useFakeTimers();
    const api = routes({}, {}, { [`${LIVE}/datalookups/3302`]: () => json(403, {}) });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    const state = result.current.stateFor(SCHEME_ID);
    expect(state.status).toBe("ready");
    if (state.status === "ready") {
      expect(state.plan.unmoved).toBe(1);
      expect(state.plan.sources.find((source) => source.id === "export-lookups")?.size).toEqual({ lookups: 1, rows: 0 });
      // Slice 7 Task 19: the source records each lookup by id, so that its card lists them.
      expect(state.plan.sources.find((source) => source.id === "export-lookups")?.records?.map((record) => record.id)).toEqual([3302]);
    }
  });

  it("reads a lookup page again after a network failure, such as a 502 on the preflight, and reaches the plan", async () => {
    vi.useFakeTimers();
    let sent = 0;
    const lookupPage = () => {
      sent += 1;
      if (sent === 1) return Promise.reject(new TypeError("synthetic"));
      return json(200, {
        dataLookupId: 3302,
        displayName: "Postcodes",
        organiseDirectory: null,
        columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
        rows: [{ rowNumber: 1, items: ["ZZ1"] }],
        rowCount: 1,
      });
    };
    const api = routes({}, {}, { [`${LIVE}/datalookups/3302`]: lookupPage });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
    expect(sent).toBe(2);
  });

  it("gives the wait text for each reason", () => {
    expect(slowDownText(8000, 1, "rate-limit")).toBe(
      "SchemeServe asked Assist to send fewer reads. Assist waits 8 seconds, then reads again. This is retry 1 of 6.",
    );
    expect(slowDownText(5000, 2, "unavailable")).toBe(
      "Assist could not get an answer from SchemeServe. Assist waits 5 seconds, then reads again. This is retry 2 of 6.",
    );
  });

  it("names the lookup id when a lookup read fails with another status", async () => {
    vi.useFakeTimers();
    const api = routes({}, {}, { [`${LIVE}/datalookups/3302`]: () => json(400, {}) });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    const state = result.current.stateFor(SCHEME_ID);
    expect(state.status).toBe("failed");
    if (state.status === "failed") expect(state.reason).toContain("lookup 3302");
  });

  it("keeps the doubled pause of the session for a new export after a failed one", async () => {
    vi.useFakeTimers();
    const api = routes({ [`${LIVE}/rules/4002`]: { count: 1000 } });
    const { result } = renderExport(api.fake.fetch);
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", KINDS);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("failed");
    const sent = api.flight.times.length;
    const lastSend = api.flight.times[sent - 1];
    await act(async () => {
      const pending = result.current.read(SCHEME_ID, "saved", ["question-set"]);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
    // The last 429 set a wait of 60 seconds and a pause of 10 seconds. The new export keeps both.
    expect(api.flight.times.slice(sent, sent + 2)).toEqual([lastSend + 60_000, lastSend + 70_000]);
  });

  it("makes a new export wait for an open read of the dropped export", async () => {
    vi.useFakeTimers();
    const held = deferred<Response>();
    const api = routes({}, { [`${LIVE}/schemes/${SCHEME_ID}`]: held.promise });
    const { result } = renderExport(api.fake.fetch);
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = result.current.read(SCHEME_ID, "saved", ["question-set"]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.fake.calls).toHaveLength(1);
    await act(async () => {
      second = result.current.read(SCHEME_ID, "saved", ["question-set"]);
      await vi.advanceTimersByTimeAsync(5000);
    });
    // The summary of the usage job goes to the Worker, not to SchemeServe.
    expect(withoutSummaries(api.fake.calls)).toHaveLength(1);
    await act(async () => {
      held.resolve(json(200, { schemeId: SCHEME_ID, name: "Synthetic shop", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [5] }));
      await vi.runAllTimersAsync();
      await Promise.all([first, second]);
    });
    expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
    expect(api.flight.most).toBe(1);
    expect(api.flight.times[1] - api.flight.times[0]).toBeGreaterThanOrEqual(5000);
  });

  // An exception after the reads. The failure text names the kind of error, never its message. The console and the
  // Debug note keep the error for Nic.
  describe("an unexpected error", () => {
    const SECRET = "synthetic record text";

    class SyntheticError extends Error {
      override name = "SyntheticError";
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function readyExport(download = vi.fn()) {
      vi.useFakeTimers();
      const api = routes();
      const session = liveSession();
      const rendered = renderHook(() => useExport({ session, fetch: api.fake.fetch, onSessionEnded: vi.fn(), download }));
      await act(async () => {
        const pending = rendered.result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.runAllTimersAsync();
        await pending;
      });
      expect(rendered.result.current.stateFor(SCHEME_ID).status).toBe("ready");
      return rendered;
    }

    // Nic, 2026-12-31: a zip of a large bundle takes some seconds, so the state has the count of the batches.
    it("shows the count of the batch while it makes the zip, and takes no new cut then", async () => {
      const download = vi.fn();
      const { result } = await readyExport(download);
      let release = () => {};
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      const held = new Promise<void>((resolve) => (release = resolve));
      vi.spyOn(crypto.subtle, "digest").mockImplementation(async (name, data) => {
        await held;
        return digest(name, data);
      });
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = result.current.download(SCHEME_ID, "zip", false);
      });
      const making = result.current.stateFor(SCHEME_ID);
      if (making.status !== "ready") throw new Error(making.status);
      expect(making.making).toEqual({ batch: 1, total: making.plan.batches });
      expect(download).not.toHaveBeenCalled();
      await act(async () => {
        await result.current.choose(SCHEME_ID, { ...NO_CUT, insurers: [5] });
      });
      expect(result.current.stateFor(SCHEME_ID)).toBe(making);
      await act(async () => {
        release();
        await pending;
      });
      const done = result.current.stateFor(SCHEME_ID);
      if (done.status !== "ready") throw new Error(done.status);
      expect(done).not.toHaveProperty("making");
      expect(done.done?.files).toHaveLength(1);
      expect(download).toHaveBeenCalledTimes(1);
    });

    // Review of slice 19 Task 28: the zip of the first plan did not end, so a new cut of the next plan did nothing.
    it("takes a new cut of a plan that the person read during the zip of another plan, and still gives that zip", async () => {
      const download = vi.fn();
      const { result } = await readyExport(download);
      let release = () => {};
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      const held = new Promise<void>((resolve) => (release = resolve));
      vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(async (name, data) => {
        await held;
        return digest(name, data);
      });
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = result.current.download(SCHEME_ID, "zip", false);
      });
      await act(async () => {
        const read = result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.runAllTimersAsync();
        await read;
      });
      await act(async () => {
        const chosen = result.current.choose(SCHEME_ID, { ...NO_CUT, insurers: [5] });
        await vi.runAllTimersAsync();
        await chosen;
      });
      const next = result.current.stateFor(SCHEME_ID);
      if (next.status !== "ready") throw new Error(next.status);
      expect(next).toMatchObject({ building: false, plan: { chosenInsurers: [5] } });
      expect(download).not.toHaveBeenCalled();
      await act(async () => {
        release();
        await pending;
      });
      expect(download).toHaveBeenCalledTimes(1);
      expect(result.current.stateFor(SCHEME_ID)).toBe(next);
    });

    it("gives no zip when the page closes before the zip is complete", async () => {
      const download = vi.fn();
      const { result, unmount } = await readyExport(download);
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = result.current.download(SCHEME_ID, "zip", false);
        unmount();
        await pending;
      });
      expect(download).not.toHaveBeenCalled();
    });

    it("names the kind of error in the text when the build after the reads throws, and logs the error", async () => {
      vi.useFakeTimers();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = new TypeError(SECRET);
      vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
        throw thrown;
      });
      const { result } = renderExport(routes().fake.fetch);
      await act(async () => {
        const pending = result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.runAllTimersAsync();
        await pending;
      });
      const state = result.current.stateFor(SCHEME_ID);
      expect(state).toEqual({
        status: "failed",
        reason: "Assist stopped because of an unexpected error (TypeError). Assist made no file.",
        debug: `TypeError: ${SECRET}`,
      });
      if (state.status === "failed") expect(state.reason).not.toContain(SECRET);
      expect(logged).toHaveBeenCalledWith("Assist export:", thrown);
    });

    it("names the kind of error in the text when a new build for a cut throws, and logs the error", async () => {
      const { result } = await readyExport();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = new RangeError(SECRET);
      vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
        throw thrown;
      });
      await act(async () => {
        const pending = result.current.choose(SCHEME_ID, NO_CUT);
        await vi.runAllTimersAsync();
        await pending;
      });
      expect(result.current.stateFor(SCHEME_ID)).toEqual({
        status: "failed",
        reason: "Assist stopped because of an unexpected error (RangeError). Assist made no file.",
        debug: `RangeError: ${SECRET}`,
      });
      expect(logged).toHaveBeenCalledWith("Assist export:", thrown);
    });

    it("names the kind of error in the text when the download throws, and logs the error", async () => {
      const thrown = new SyntheticError(SECRET);
      const download = vi.fn(() => {
        throw thrown;
      });
      const { result } = await readyExport(download);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      await act(async () => {
        await result.current.download(SCHEME_ID, "zip", false);
      });
      expect(result.current.stateFor(SCHEME_ID)).toEqual({
        status: "failed",
        reason: "Assist stopped because of an unexpected error (SyntheticError). Assist made no file.",
        debug: `SyntheticError: ${SECRET}`,
      });
      expect(logged).toHaveBeenCalledWith("Assist export:", thrown);
    });
  });

  // Template export, slice 7 Task 13. The record comes from the API, and the file from a signed link to storage.
  describe("templates", () => {
    const LINK = "https://schemeservelive.blob.core.windows.net/archive/7/documenttemplate_id_8401_1.docx";
    const TEMPLATE_KINDS: BundleKind[] = [...KINDS, "templates"];

    function templateRoutes(file: FetchHandler = () => new Response(new Uint8Array([80, 75, 3, 4]), { status: 200 }), replaced: Record<string, FetchHandler> = {}) {
      return routes({}, {}, {
        [`${LIVE}/documenttemplates/`]: () => json(200, page([{ documentTemplateId: 8401, name: "Synth schedule", insurerId: 5, schemeId: SCHEME_ID }])),
        [`${LIVE}/documenttemplates/8401`]: () =>
          json(200, { documentTemplateId: 8401, schemeId: SCHEME_ID, insurerId: 5, name: "Synth schedule", type: "DOCX", fileExtension: "docx", fileUrl: `${LINK}?sig=synthetic`, enabled: true }),
        [LINK]: file,
        ...replaced,
      });
    }

    async function readTemplates(api: ReturnType<typeof templateRoutes>) {
      const { result } = renderExport(api.fake.fetch);
      await act(async () => {
        const pending = result.current.read(SCHEME_ID, "saved", TEMPLATE_KINDS);
        await vi.runAllTimersAsync();
        await pending;
      });
      return result.current.stateFor(SCHEME_ID);
    }

    it("reads each template and its file, and offers the template in the cut", async () => {
      vi.useFakeTimers();
      const api = templateRoutes();
      const state = await readTemplates(api);
      expect(state.status).toBe("ready");
      if (state.status !== "ready") return;
      expect(state.plan.exclusions).toContainEqual({ kind: "template", sourceId: 8401, name: "Synth schedule", insurer: "Synth Insurer", excluded: false, bytes: 4 });
      expect(state.plan.batchList.map((batch) => batch.file)).toContain("templates-1.json");
      expect(state.plan.unmoved).toBe(0);
      expect(state.plan.sources.find((source) => source.id === "export-template-files")?.size).toEqual({ templates: 1, bytes: 4 });
      expect(state.plan.sources.find((source) => source.id === "export-template-files")?.records).toEqual([{ id: 8401, name: "Synth schedule" }]);
      // The file read goes to storage with no token and no cookie.
      const file = api.fake.calls.find((call) => call.url.startsWith(LINK));
      expect(file?.init.credentials).toBe("omit");
      expect(new Headers(file?.init.headers).get("Authorization")).toBeNull();
    });

    it("goes on when storage refuses the file, and lists the template as unmoved in the plan", async () => {
      vi.useFakeTimers();
      const state = await readTemplates(templateRoutes(() => new Response("synthetic", { status: 403 })));
      expect(state.status).toBe("ready");
      if (state.status !== "ready") return;
      expect(state.plan.unmoved).toBe(1);
      expect(state.plan.exclusions.some((item) => item.kind === "template")).toBe(false);
    });

    it("fails with the templates text when the template list cannot be read", async () => {
      vi.useFakeTimers();
      const state = await readTemplates(templateRoutes(undefined, { [`${LIVE}/documenttemplates/`]: () => json(403, {}) }));
      expect(state).toEqual({ status: "failed", reason: `${EXPORT_TEXT.templatesUnreadable} SchemeServe returned status 403.` });
    });

    // Slice 10 Task 12: template 8402 is under insurer 9, which is not on the scheme. The question set names it, so the
    // bundle holds it. Template 8403 is under insurer 12, but its read fails, so no cut can hold it.
    describe("the insurers of templates that are not on the scheme", () => {
      const LINK_2 = "https://schemeservelive.blob.core.windows.net/archive/7/documenttemplate_id_8402_1.docx";
      const INSURER_9 = { insurerId: 9, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null, masterAccountId: 7, logoPath: null };

      function otherRoutes(insurer: FetchHandler = () => json(200, INSURER_9)) {
        return templateRoutes(undefined, {
          [`${LIVE}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID, privacyDocumentTemplateId: "8402" }),
          [`${LIVE}/documenttemplates/`]: () =>
            json(
              200,
              page([
                { documentTemplateId: 8401, name: "Synth schedule", insurerId: 5, schemeId: SCHEME_ID },
                { documentTemplateId: 8402, name: "Synth privacy", insurerId: 9, schemeId: SCHEME_ID },
                { documentTemplateId: 8403, name: "Synth old", insurerId: 12, schemeId: SCHEME_ID },
              ]),
            ),
          [`${LIVE}/documenttemplates/8402`]: () =>
            json(200, { documentTemplateId: 8402, schemeId: SCHEME_ID, insurerId: 9, name: "Synth privacy", type: "DOCX", fileExtension: "docx", fileUrl: `${LINK_2}?sig=synthetic`, enabled: true }),
          [`${LIVE}/documenttemplates/8403`]: () => json(404, {}),
          [LINK_2]: () => new Response(new Uint8Array([80, 75, 3, 4]), { status: 200 }),
          [`${LIVE}/insurers/9`]: insurer,
        });
      }

      // The manifest that the export gives, from the download of the separate files.
      async function manifestOf(rendered: { result: { current: ReturnType<typeof useExport> } }): Promise<Manifest> {
        await act(async () => {
          await rendered.result.current.download(SCHEME_ID, "files", false);
        });
        const call = downloads.mock.calls.find(([name]) => name === "manifest.json");
        if (!call) throw new Error("no manifest");
        return JSON.parse(new TextDecoder().decode(call[1] as Uint8Array)) as Manifest;
      }

      const downloads = vi.fn();

      async function readOther(api: ReturnType<typeof otherRoutes>, kinds: BundleKind[] = TEMPLATE_KINDS) {
        downloads.mockClear();
        const session = liveSession();
        const rendered = renderHook(() => useExport({ session, fetch: api.fake.fetch, onSessionEnded: vi.fn(), download: downloads }));
        await act(async () => {
          const pending = rendered.result.current.read(SCHEME_ID, "saved", kinds);
          await vi.runAllTimersAsync();
          await pending;
        });
        return rendered;
      }

      it("reads the record of the insurer, holds it in the bundle, and lists the read in the sources", async () => {
        vi.useFakeTimers();
        const api = otherRoutes();
        const rendered = await readOther(api);
        const state = rendered.result.current.stateFor(SCHEME_ID);
        expect(state.status).toBe("ready");
        if (state.status !== "ready") return;
        expect(state.plan.sources.find((source) => source.id === "export-template-insurers")).toMatchObject({ path: "/insurers/{id}", size: { insurers: 1 }, records: [{ id: 9, name: "Spare Insurer" }] });
        // Template 8403 has no read, so Assist does not read insurer 12.
        expect(api.callsTo(`${LIVE}/insurers/12`)).toBe(0);
        expect(api.callsTo(`${LIVE}/insurers/9`)).toBe(1);
        const manifest = await manifestOf(rendered);
        expect(manifest.scheme.templateInsurers).toEqual([{ sourceId: 9, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null }]);
        expect(manifest.scheme.insurers.map(({ sourceId }) => sourceId)).toEqual([5]);
      });

      it.each([403, 404])("goes on with no record when SchemeServe answers %i", async (status) => {
        vi.useFakeTimers();
        const rendered = await readOther(otherRoutes(() => json(status, {})));
        const state = rendered.result.current.stateFor(SCHEME_ID);
        expect(state.status).toBe("ready");
        if (state.status !== "ready") return;
        expect(state.plan.sources.find((source) => source.id === "export-template-insurers")?.size).toEqual({ insurers: 0 });
        const manifest = await manifestOf(rendered);
        expect(manifest.scheme).not.toHaveProperty("templateInsurers");
        expect(manifest.references).toContainEqual({ kind: "insurer", sourceId: 9, name: "", held: false });
      });

      it("stops the export with the text and the insurer id when the read fails in another way", async () => {
        vi.useFakeTimers();
        const rendered = await readOther(otherRoutes(() => json(500, {})));
        expect(rendered.result.current.stateFor(SCHEME_ID)).toEqual({
          status: "failed",
          reason: `${EXPORT_TEXT.templateInsurerUnreadable} The read stopped at insurer 9. SchemeServe returned status 500.`,
        });
      });

      it("reads no insurer without the Templates kind", async () => {
        vi.useFakeTimers();
        const api = otherRoutes();
        const rendered = await readOther(api, KINDS);
        expect(rendered.result.current.stateFor(SCHEME_ID).status).toBe("ready");
        expect(api.callsTo(`${LIVE}/insurers/9`)).toBe(0);
      });
    });

    it("does not read a template file without the Templates kind", async () => {
      vi.useFakeTimers();
      const api = templateRoutes();
      const { result } = renderExport(api.fake.fetch);
      await act(async () => {
        const pending = result.current.read(SCHEME_ID, "saved", KINDS);
        await vi.runAllTimersAsync();
        await pending;
      });
      expect(result.current.stateFor(SCHEME_ID).status).toBe("ready");
      expect(api.callsTo(`${LIVE}/documenttemplates/8401`)).toBe(0);
      expect(api.fake.calls.some((call) => call.url.startsWith(LINK))).toBe(false);
    });
  });
});

describe("unexpectedReason", () => {
  it("adds the name of an Error, and never its message", () => {
    expect(unexpectedReason(new TypeError("synthetic record text"))).toBe("Assist stopped because of an unexpected error (TypeError). Assist made no file.");
  });

  it("gives the plain text for a value that is not an Error, or for a name that is not a plain identifier", () => {
    expect(unexpectedReason("synthetic record text")).toBe(EXPORT_TEXT.unexpected);
    const odd = new Error("x");
    odd.name = "synthetic record text";
    expect(unexpectedReason(odd)).toBe(EXPORT_TEXT.unexpected);
  });
});
