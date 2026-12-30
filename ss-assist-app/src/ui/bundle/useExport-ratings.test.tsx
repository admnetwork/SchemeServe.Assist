// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { withoutSummaries } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import { LOOKUP_UNMOVED_TEXT, RATING_UNMOVED_TEXT } from "../../domain/bundle/scheme";
import type { BundleKind, Manifest } from "../../domain/bundle/types";
import { EXPORT_TEXT, NO_CUT, useExport, type ExportExtras } from "./useExport";

// Slice 10 Task 17: the export reads the ratings of the scheme for the lookups that a rating names, and takes a rating
// file and picked lookups. Synthetic data only. No value comes from inputs/.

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

function page(items: unknown[]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function lookupRead(dataLookupId: number, displayName: string) {
  return {
    dataLookupId,
    displayName,
    organiseDirectory: null,
    columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
    rows: [{ rowNumber: 1, items: ["ZZ1"] }],
    rowCount: 1,
  };
}

const RATINGS_LIST = {
  schemeId: SCHEME_ID,
  recordTypes: { firstPremium: { main: [{ ratingId: 901, insurerId: 5 }], riskGroups: {} }, adjustment: { main: [], riskGroups: {} }, renewal: { main: [], riskGroups: {} } },
};

// Rating 901 reads "Synth Commission Rates" with a column suffix, a name that the account does not have, and a name
// that the account has twice.
const RATING_901 = {
  ratingId: 901,
  schemeId: SCHEME_ID,
  tables: [
    {
      runIndex: 0,
      rows: [
        {
          conditions: [
            { name: "AnswerLookup", parameter: "Q_Key|Synth Absent", value: "D", columnIndex: 0 },
            { name: "AnswerLookup", parameter: "Q_Key|Synth Twin", value: "D", columnIndex: 1 },
          ],
          actions: [{ name: "SetRateFromLookup", parameter: "Q_Key|Synth Commission Rates[Rate]", value: "Q_Rate|Rate", columnIndex: 2 }],
        },
      ],
    },
  ],
};

function routes(replaced: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [`${LIVE}/schemes/${SCHEME_ID}`]: () => json(200, { schemeId: SCHEME_ID, name: "Synthetic shop", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [5] }),
    [`${LIVE}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }),
    [`${LIVE}/insurers/`]: () =>
      json(200, page([{ insurerId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null, masterAccountId: 7, logoPath: null }])),
    [`${LIVE}/datalookups/`]: () =>
      json(
        200,
        page([
          { dataLookupId: 3310, displayName: "Synth Commission Rates" },
          { dataLookupId: 3311, displayName: "Synth Picked" },
          { dataLookupId: 3312, displayName: "Synth Twin" },
          { dataLookupId: 3313, displayName: "Synth Twin" },
        ]),
      ),
    [`${LIVE}/documenttemplates/`]: () => json(200, page([])),
    [`${LIVE}/ratings/`]: () => json(200, page([RATINGS_LIST])),
    [`${LIVE}/ratings/901`]: () => json(200, RATING_901),
    [`${LIVE}/datalookups/3310`]: () => json(200, lookupRead(3310, "Synth Commission Rates")),
    [`${LIVE}/datalookups/3311`]: () => json(200, lookupRead(3311, "Synth Picked")),
    ...replaced,
  };
  const fake = fakeFetch((url, init) => {
    const parsed = new URL(url);
    const handler = table[parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  const callsTo = (prefix: string) => fake.calls.filter((call) => new URL(call.url).pathname.startsWith(prefix)).length;
  return { fake, callsTo };
}

const downloads = vi.fn();

async function readWith(api: ReturnType<typeof routes>, kinds: BundleKind[], extras?: ExportExtras) {
  vi.useFakeTimers();
  downloads.mockClear();
  const session = liveSession();
  const rendered = renderHook(() => useExport({ session, fetch: api.fake.fetch, onSessionEnded: vi.fn(), download: downloads }));
  await act(async () => {
    const pending = rendered.result.current.read(SCHEME_ID, "saved", kinds, extras);
    await vi.runAllTimersAsync();
    await pending;
  });
  const state = rendered.result.current.stateFor(SCHEME_ID);
  if (state.status !== "ready") throw new Error(`expected a plan, got ${JSON.stringify(state)}`);
  return { rendered, plan: state.plan };
}

async function manifestOf(rendered: Awaited<ReturnType<typeof readWith>>["rendered"]): Promise<Manifest> {
  await act(async () => {
    await rendered.result.current.download(SCHEME_ID, "files", false);
  });
  const call = downloads.mock.calls.find(([name]) => name === "manifest.json");
  if (!call) throw new Error("no manifest");
  return JSON.parse(new TextDecoder().decode(call[1] as Uint8Array)) as Manifest;
}

describe("useExport and the lookups that a rating names", () => {
  it("holds a lookup that only a rating names, with only the Lookups kind", async () => {
    const api = routes();
    const { rendered, plan } = await readWith(api, ["lookups"]);
    expect(plan.sources.find((source) => source.id === "export-ratings")).toMatchObject({ path: `/ratings?schemes=${SCHEME_ID}`, size: { ratings: 1 } });
    expect(plan.sources.find((source) => source.id === "export-lookups")).toMatchObject({
      name: "Lookups that the set, the rules, and the ratings name",
      records: [{ id: 3310, name: "Synth Commission Rates (rating)" }],
    });
    expect(plan.lookupNotes).toEqual([]);
    const manifest = await manifestOf(rendered);
    expect(manifest.units).toContainEqual({ kind: "lookup", sourceId: 3310, batch: "lookups-1.json" });
    expect(manifest.lookupSources).toEqual({ ratings: "read", lookups: [{ sourceId: 3310, from: ["rating"] }] });
    expect(manifest.unmoved).toContainEqual(expect.objectContaining({ kind: "lookup", sourceId: "Synth Absent", reason: LOOKUP_UNMOVED_TEXT.ratingMissing }));
    expect(manifest.unmoved).toContainEqual(expect.objectContaining({ kind: "lookup", sourceId: "Synth Twin", reason: LOOKUP_UNMOVED_TEXT.ratingAmbiguous }));
    // Only GET reads. The export sends no write.
    expect(withoutSummaries(api.fake.calls).every((call) => (call.init.method ?? "GET") === "GET")).toBe(true);
  });

  it("goes on with a warning when SchemeServe refuses the ratings read, and the bundle records it", async () => {
    const api = routes({ [`${LIVE}/ratings/`]: () => json(403, { error: "synthetic" }) });
    const { rendered, plan } = await readWith(api, ["lookups"]);
    expect(plan.lookupNotes).toContain(EXPORT_TEXT.ratingsUnread);
    expect(plan.sources.find((source) => source.id === "export-ratings")).toMatchObject({ note: EXPORT_TEXT.ratingsUnread });
    const manifest = await manifestOf(rendered);
    expect(manifest.lookupSources).toEqual({ ratings: "unread", lookups: [] });
  });

  it("goes on with a warning when one rating is in another form", async () => {
    const api = routes({ [`${LIVE}/ratings/901`]: () => json(200, { ratingId: 901, tables: "synthetic" }) });
    const { plan } = await readWith(api, ["lookups"]);
    expect(plan.lookupNotes).toContain(EXPORT_TEXT.ratingsUnread);
  });

  it("adds the lookups that a rating file names and the lookups that the person picked", async () => {
    const api = routes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const file = ['"SetFeeFromLookup:Q_Key|synth commission rates"', '"Q_Fee|Fee"'].join("\r\n");
    const { rendered, plan } = await readWith(api, ["lookups"], { ratingFiles: [file], picked: [3311] });
    expect(plan.sources.find((source) => source.id === "export-lookups")?.records).toEqual([
      { id: 3310, name: "Synth Commission Rates (rating file)" },
      { id: 3311, name: "Synth Picked (picked)" },
    ]);
    expect(plan.picked).toEqual([3311]);
    expect(plan.accountLookups.map(({ id }) => id)).toEqual([3310, 3311, 3312, 3313]);
    const manifest = await manifestOf(rendered);
    expect(manifest.lookupSources?.lookups).toEqual([
      { sourceId: 3310, from: ["rating-file"] },
      { sourceId: 3311, from: ["picked"] },
    ]);
  });

  // Slice 13 Task 28.
  it("does not offer the notes lookup of a scheme, and still finds the lookups that a rating file names", async () => {
    const api = routes({
      [`${LIVE}/ratings/`]: () => json(200, page([])),
      [`${LIVE}/datalookups/`]: () => json(200, page([{ dataLookupId: 3310, displayName: "Synth Commission Rates" }, { dataLookupId: 3311, displayName: "Assist notes - scheme 55" }])),
    });
    const { plan } = await readWith(api, ["lookups"], { ratingFiles: ['"SetFeeFromLookup:Q_Key|synth commission rates"\r\n"Q_Fee|Fee"'] });
    expect(plan.accountLookups).toEqual([{ id: 3310, name: "Synth Commission Rates" }]);
    expect(plan.sources.find((source) => source.id === "export-lookups")?.records).toEqual([{ id: 3310, name: "Synth Commission Rates (rating file)" }]);
  });

  it("says why no lookup is in the cut", async () => {
    const api = routes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const { plan } = await readWith(api, ["lookups"]);
    expect(plan.lookupNotes).toEqual([EXPORT_TEXT.noRatings, EXPORT_TEXT.noLookups]);
  });

  it("says that Assist found no ratings, and still builds the plan with the picks", async () => {
    const api = routes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const { plan } = await readWith(api, ["lookups"], { picked: [3311] });
    expect(plan.lookupNotes).toEqual([EXPORT_TEXT.noRatings]);
    expect(plan.sources.find((source) => source.id === "export-ratings")).toMatchObject({ size: { ratings: 0 }, note: EXPORT_TEXT.noRatings });
  });

  it("does not read the ratings without the Lookups kind", async () => {
    const api = routes();
    const { plan } = await readWith(api, ["question-set"]);
    expect(api.callsTo("/ratings")).toBe(0);
    expect(plan.lookupNotes).toEqual([]);
    expect(plan.accountLookups).toEqual([]);
  });
});

// Review fix 1: a change of the cut or a download keeps the picks of the read, so the panel does not reset the ticks
// that the person made after the read.
describe("useExport keeps the picks of the read", () => {
  it("gives the same picks after a change of the cut and after a download", async () => {
    const api = routes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const { rendered, plan } = await readWith(api, ["lookups"], { picked: [3311] });
    const before = plan.picked;
    await act(async () => {
      const pending = rendered.result.current.choose(SCHEME_ID, { ...NO_CUT, limits: plan.limits });
      await vi.runAllTimersAsync();
      await pending;
    });
    const chosen = rendered.result.current.stateFor(SCHEME_ID);
    if (chosen.status !== "ready") throw new Error("expected a plan");
    expect(chosen.plan.picked).toBe(before);
    await manifestOf(rendered);
    const given = rendered.result.current.stateFor(SCHEME_ID);
    if (given.status !== "ready") throw new Error("expected a plan");
    expect(given.plan.picked).toBe(before);
  });
});

// Slice 12 Task 2: the export keeps each rating read. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 2. These
// tests give the kind to the read directly.
describe("useExport with the Ratings kind", () => {
  function fullRating(ratingId: number, riskGroupId: number, recordType: string, fields: Json = {}): Json {
    return {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: SCHEME_ID,
      insurerId: 5,
      riskGroupId,
      recordType,
      effectiveFromDate: "2026-01-01T00:00:00",
      effectiveToDate: "2027-01-01T00:00:00",
      masterAccountId: 7,
      tables: [
        {
          runIndex: 0,
          rows: [{ conditions: [{ name: "Answer", parameter: "Synth_Years", value: "3", columnIndex: 0 }], actions: [{ name: "SetRateFromLookup", parameter: "Q_Key|3310[Rate]", value: "1", columnIndex: 1 }] }],
        },
      ],
      ...fields,
    };
  }

  // Rating 911 is a main rating, 912 is a rating of risk group 12, 913 fails with 403, and 914 is not found (404).
  const LIST = {
    schemeId: SCHEME_ID,
    recordTypes: {
      firstPremium: { main: [{ ratingId: 911, insurerId: 5 }], riskGroups: { "12": [{ ratingId: 912, insurerId: 5 }] } },
      adjustment: { main: [{ ratingId: 913, insurerId: 5 }], riskGroups: {} },
      renewal: { main: [{ ratingId: 914, insurerId: 5 }], riskGroups: {} },
    },
  };

  function ratingRoutes(replaced: Record<string, FetchHandler> = {}) {
    return routes({
      [`${LIVE}/ratings/`]: () => json(200, page([LIST])),
      [`${LIVE}/ratings/911`]: () => json(200, fullRating(911, 0, "First Premium")),
      [`${LIVE}/ratings/912`]: () => json(200, fullRating(912, 12, "First Premium", { effectiveToDate: "2020-01-01T00:00:00" })),
      [`${LIVE}/ratings/913`]: () => json(403, { error: "synthetic" }),
      [`${LIVE}/ratings/914`]: () => json(404, { error: "synthetic" }),
      ...replaced,
    });
  }

  const callsOf = (api: ReturnType<typeof routes>, path: string) => api.fake.calls.filter((call) => new URL(call.url).pathname === path).length;

  it("holds one record for each live rating that the list gives", async () => {
    const api = ratingRoutes({ [`${LIVE}/ratings/913`]: () => json(200, fullRating(913, 0, "Adjustment")) });
    const { rendered } = await readWith(api, ["question-set", "ratings"]);
    const manifest = await manifestOf(rendered);
    expect(manifest.units.filter((unit) => unit.kind === "rating")).toEqual([
      { kind: "rating", sourceId: 911, batch: "ratings-1.json" },
      { kind: "rating", sourceId: 912, batch: "ratings-1.json" },
      { kind: "rating", sourceId: 913, batch: "ratings-1.json" },
    ]);
    expect(manifest.ratings?.map(({ sourceId, riskGroupId, recordType, expired }) => ({ sourceId, riskGroupId, recordType, expired }))).toEqual([
      { sourceId: 911, riskGroupId: 0, recordType: "First Premium", expired: false },
      { sourceId: 912, riskGroupId: 12, recordType: "First Premium", expired: true },
      { sourceId: 913, riskGroupId: 0, recordType: "Adjustment", expired: false },
    ]);
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([]);
    // The export reads no lookup without the Lookups kind, and sends no write.
    expect(manifest.lookupSources).toBeUndefined();
    expect(withoutSummaries(api.fake.calls).every((call) => (call.init.method ?? "GET") === "GET")).toBe(true);
  });

  it("reads each rating once with the Lookups and the Ratings kinds", async () => {
    const api = ratingRoutes();
    const { rendered } = await readWith(api, ["question-set", "lookups", "ratings"]);
    for (const id of [911, 912, 913, 914]) expect(callsOf(api, `/ratings/${id}`), `rating ${id}`).toBe(1);
    const manifest = await manifestOf(rendered);
    expect(manifest.units.filter((unit) => unit.kind === "rating").map((unit) => unit.sourceId)).toEqual([911, 912]);
    // The lookup that the ratings name by id goes with the Lookups kind.
    expect(manifest.lookupSources?.lookups).toContainEqual({ sourceId: 3310, from: ["rating"] });
  });

  it("puts a failed read in unmoved and in lookupSources, and a 404 read in neither", async () => {
    const api = ratingRoutes();
    const { rendered } = await readWith(api, ["question-set", "lookups", "ratings"]);
    const manifest = await manifestOf(rendered);
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([
      { kind: "rating", sourceId: 913, reason: RATING_UNMOVED_TEXT.readFailed, code: "rating:read-failed" },
    ]);
    expect(manifest.lookupSources?.ratings).toBe("unread");
    expect(manifest.units.some((unit) => unit.sourceId === 914)).toBe(false);
    expect(manifest.unmoved.some((item) => item.sourceId === 914)).toBe(false);
  });

  it("gives a note for the ratings, not for the lookups, when a rating read fails with Ratings and no Lookups", async () => {
    const api = ratingRoutes();
    const { plan } = await readWith(api, ["question-set", "ratings"]);
    expect(plan.sources.find((source) => source.id === "export-ratings")?.note).toBe(EXPORT_TEXT.ratingsUnmoved);
    expect(plan.lookupNotes).toEqual([]);
  });

  it("keeps the lookups note when a rating read fails with Lookups and Ratings", async () => {
    const api = ratingRoutes();
    const { plan } = await readWith(api, ["question-set", "lookups", "ratings"]);
    expect(plan.sources.find((source) => source.id === "export-ratings")?.note).toBe(EXPORT_TEXT.ratingsUnread);
  });

  it("records the ratings as read when the only failed read is a 404", async () => {
    const api = ratingRoutes({ [`${LIVE}/ratings/913`]: () => json(404, { error: "synthetic" }) });
    const { rendered } = await readWith(api, ["question-set", "lookups", "ratings"]);
    const manifest = await manifestOf(rendered);
    expect(manifest.lookupSources?.ratings).toBe("read");
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([]);
  });

  it("puts a rating in another form in unmoved with the reason", async () => {
    const api = ratingRoutes({ [`${LIVE}/ratings/913`]: () => json(200, { ratingId: 913, tables: [] }) });
    const { rendered } = await readWith(api, ["question-set", "ratings"]);
    const manifest = await manifestOf(rendered);
    expect(manifest.unmoved).toContainEqual({ kind: "rating", sourceId: 913, reason: RATING_UNMOVED_TEXT.unreadable, code: "rating:unreadable" });
  });

  it("stops the export when the ratings list read fails with the Ratings kind", async () => {
    vi.useFakeTimers();
    const api = ratingRoutes({ [`${LIVE}/ratings/`]: () => json(403, { error: "synthetic" }) });
    const session = liveSession();
    const rendered = renderHook(() => useExport({ session, fetch: api.fake.fetch, onSessionEnded: vi.fn(), download: downloads }));
    await act(async () => {
      const pending = rendered.result.current.read(SCHEME_ID, "saved", ["question-set", "ratings"]);
      await vi.runAllTimersAsync();
      await pending;
    });
    expect(rendered.result.current.stateFor(SCHEME_ID)).toEqual({ status: "failed", reason: `${EXPORT_TEXT.ratingsUnreadable} SchemeServe returned status 403. ${EXPORT_TEXT.ratingsClear}` });
  });

  it("lists the ratings in summary.md", async () => {
    const api = ratingRoutes();
    const { rendered } = await readWith(api, ["question-set", "ratings"]);
    await act(async () => {
      await rendered.result.current.download(SCHEME_ID, "files", true);
    });
    const call = downloads.mock.calls.find(([name]) => name === "summary.md");
    if (!call) throw new Error("no summary");
    const text = new TextDecoder().decode(call[1] as Uint8Array);
    expect(text).toContain("## Ratings");
    expect(text).toContain("- Rating 911: insurer Synth Insurer, Main, First Premium, from 2026-01-01T00:00:00 to 2027-01-01T00:00:00. 1 table, 1 row.");
    expect(text).toContain("- Rating 912: insurer Synth Insurer, risk group Contents, First Premium, from 2026-01-01T00:00:00 to 2020-01-01T00:00:00. 1 table, 1 row. Expired.");
  });
  // Slice 12 Task 3: the count of ratings in the cut, the cut by insurer, and the note for an empty ratings list.
  it("gives the count of ratings in the cut, and a cut by insurer changes it", async () => {
    const api = ratingRoutes({
      [`${LIVE}/ratings/912`]: () => json(200, fullRating(912, 12, "First Premium", { insurerId: 6 })),
      [`${LIVE}/ratings/913`]: () => json(200, fullRating(913, 0, "Adjustment")),
    });
    const { rendered, plan } = await readWith(api, ["question-set", "ratings"]);
    expect(plan.ratings).toBe(3);
    await act(async () => {
      const pending = rendered.result.current.choose(SCHEME_ID, { ...NO_CUT, insurers: [5], limits: plan.limits });
      await vi.runAllTimersAsync();
      await pending;
    });
    const chosen = rendered.result.current.stateFor(SCHEME_ID);
    if (chosen.status !== "ready") throw new Error("expected a plan");
    expect(chosen.plan.ratings).toBe(2);
    const manifest = await manifestOf(rendered);
    expect(manifest.units.filter((unit) => unit.kind === "rating").map((unit) => unit.sourceId)).toEqual([911, 913]);
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([]);
  });

  it("gives no count of ratings without the Ratings kind", async () => {
    const api = ratingRoutes();
    const { plan } = await readWith(api, ["question-set", "lookups"]);
    expect(plan.ratings).toBeUndefined();
    expect(plan.ratingNotes).toEqual([]);
  });

  it("says that SchemeServe lists only the ratings of the account when the ratings list is empty", async () => {
    const api = ratingRoutes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const { plan } = await readWith(api, ["question-set", "ratings"]);
    expect(plan.ratings).toBe(0);
    expect(plan.ratingNotes).toEqual([EXPORT_TEXT.noRatingRecords]);
    expect(plan.sources.find((source) => source.id === "export-ratings")?.note).toBe(EXPORT_TEXT.noRatingRecords);
  });

  it("gives the account note once with the Lookups and the Ratings kinds", async () => {
    const api = ratingRoutes({ [`${LIVE}/ratings/`]: () => json(200, page([])) });
    const { plan } = await readWith(api, ["question-set", "lookups", "ratings"]);
    expect(plan.ratingNotes).toEqual([EXPORT_TEXT.noRatingRecords]);
    expect(plan.lookupNotes).not.toContain(EXPORT_TEXT.noRatings);
  });
});
