// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { failed, passed, type Check, type CheckInput } from "../../domain/checks/types";
import type { Issue } from "../../domain/proposal";
import { buildNameIndex } from "../../domain/question-set/names";
import { validateProposal } from "../../domain/validate-proposal";
import { buildSchemeProposal, useOpenScheme } from "./useOpenScheme";

const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const CHOICE = { schemeId: 55, name: "Synthetic cargo", version: "saved" as const };
const NOT_READ = "Risk groups: Core returns them only to a user of the owning account";

function devSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

function validSet(): Record<string, unknown> {
  return JSON.parse(validRaw) as Record<string, unknown>;
}

function build(questionSet: unknown, masterAccountId = 7, choice: typeof CHOICE | { schemeId: number; name: string; version: "published" } = CHOICE, checks?: readonly Check[]) {
  return buildSchemeProposal({
    id: "open-1",
    identity: devSession().identity,
    choice,
    checks,
    scheme: { schemeId: 55, name: "Synthetic cargo", masterAccountId },
    questionSet,
    readAt: new Date("2026-11-25T10:00:00Z"),
  });
}

afterEach(cleanup);

// The rule checks need the owner, because SchemeServe hides the endorsements of another account (slice 13 Task 15).
describe("buildSchemeProposal, the account of the scheme", () => {
  it.each([
    ["the account of the session", 7, false],
    ["another account", 8, true],
    ["no account that Assist can read", 0, true],
  ])("with %s", (_label, account, otherAccount) => {
    expect(build(validSet(), account).scheme.otherAccount).toBe(otherAccount);
  });
});

describe("buildSchemeProposal, risk groups", () => {
  it("marks the risk groups as read when the list is not empty", () => {
    const opened = build(validSet());
    expect(opened.riskGroupsRead).toBe(true);
    expect(opened.proposal.context.notRead).toEqual([]);
    expect(validateProposal(opened.proposal, { readOnly: false })).toEqual([]);
  });

  it.each([
    ["the session account", 7],
    ["another account", 99],
  ])("marks an empty list as not read for a scheme of %s", (_label, owner) => {
    const opened = build({ ...validSet(), riskGroups: [] }, owner);
    expect(opened.riskGroupsRead).toBe(false);
    expect(opened.proposal.context.notRead).toEqual([NOT_READ]);
  });

  it("marks the risk groups as not read when the set does not parse", () => {
    const opened = build({ ...validSet(), questionPages: "x" });
    expect(opened.riskGroupsRead).toBe(false);
    expect(opened.questionSet).toBeUndefined();
  });
});

describe("buildSchemeProposal, checks", () => {
  function recorder(seen: CheckInput[]): Check {
    return { id: "record", level: "warn", source: "Core.cs:1", title: "Record the input", run: (input) => (seen.push(input), passed()) };
  }

  it("runs the checks after a successful parse and keeps the results in the proposal", () => {
    const opened = build(validSet());
    expect(opened.proposal.action.checks?.map((result) => [result.id, result.state])).toEqual([
      ["main-risk-group", "passed"],
      ["unique-form-name", "passed"],
      ["composite-suffix-conflict", "passed"],
      ["reserved-form-name", "passed"],
      ["form-name-whitespace", "passed"],
      ["control-type-known", "passed"],
      ["required-fields", "passed"],
      ["no-load-discount-on-page", "passed"],
      ["rule-test-type", "passed"],
      ["modifier-insurer-values", "passed"],
      ["risk-group-exists", "passed"],
      ["trigger-target-exists", "passed"],
      ["validator-target-exists", "passed"],
      ["test-question-exists", "passed"],
    ]);
    expect(validateProposal(opened.proposal, { readOnly: false })).toEqual([]);
  });

  it("gives the set's own form names as savedNames for the saved version", () => {
    const seen: CheckInput[] = [];
    build(validSet(), 7, CHOICE, [recorder(seen)]);
    expect(seen).toHaveLength(1);
    expect(seen[0].version).toBe("saved");
    expect(seen[0].riskGroupsRead).toBe(true);
    expect([...(seen[0].savedNames ?? [])].sort()).toEqual(
      ["BasicPremiumTotal", "CoverTerm", "ShopName", "ShopType", "StockItems", "StockItems_Description", "StockItems_Value"].sort(),
    );
  });

  it("gives the name index of the opened set to the checks", () => {
    const seen: CheckInput[] = [];
    const opened = build(validSet(), 7, { ...CHOICE, version: "published" }, [recorder(seen)]);
    if (!opened.questionSet) throw new Error("The set did not open.");
    expect(seen[0].nameIndex.entries).toEqual(buildNameIndex(opened.questionSet).entries);
    expect(seen[0].nameIndex.entries.map((entry) => entry.name)).toContain("StockItems_Value");
  });

  it("leaves out the two saved-only checks on the published version, and adds a note", () => {
    const opened = build(validSet(), 7, { ...CHOICE, version: "published" });
    const ids = opened.proposal.action.checks?.map((result) => result.id) ?? [];
    expect(ids).toHaveLength(12);
    expect(ids).not.toContain("reserved-form-name");
    expect(ids).not.toContain("form-name-whitespace");
    expect(opened.proposal.action.checkNotes).toEqual(["Two checks apply to the saved version only."]);
    expect(validateProposal(opened.proposal, { readOnly: false })).toEqual([]);
  });

  it("runs every check on the saved version, and adds no check note", () => {
    const opened = build(validSet());
    expect(opened.proposal.action.checks).toHaveLength(14);
    expect(opened.proposal.action.checkNotes).toBeUndefined();
  });

  it("gives null savedNames for the published version", () => {
    const seen: CheckInput[] = [];
    build(validSet(), 7, { ...CHOICE, version: "published" }, [recorder(seen)]);
    expect(seen[0].version).toBe("published");
    expect(seen[0].savedNames).toBeNull();
  });

  it("gives a plain parse issue, with the place in a separate field for Debug", () => {
    const opened = build({ ...validSet(), questionPages: "x" });
    const [issue] = opened.proposal.action.issues;
    expect(issue.title).toBe("Assist cannot read this question set");
    expect(issue.reason).toBe("SchemeServe sent the question set in a form that Assist does not expect. Assist runs no checks on it.");
    expect(issue.debug).toMatch(/^1 place does not match\. The first is \$\.questionPages: /);
    expect(validateProposal(opened.proposal, { readOnly: false }).map((item) => item.id)).toEqual(["open-scheme:parse"]);
  });

  it("runs no check when the set does not parse", () => {
    const seen: CheckInput[] = [];
    const opened = build({ ...validSet(), questionPages: "x" }, 7, CHOICE, [recorder(seen)]);
    expect(seen).toEqual([]);
    expect(opened.proposal.action.checks).toBeUndefined();
  });

  it("adds a blocking issue for a failed fail check and a note for a failed warn check", () => {
    const finding = { target: "riskGroups", message: "A synthetic finding." };
    const checks: Check[] = [
      { id: "f", level: "fail", source: "Core.cs:1", title: "F", run: () => failed([finding]) },
      { id: "w", level: "warn", source: "Core.cs:2", title: "W", run: () => failed([finding]) },
    ];
    const opened = build(validSet(), 7, CHOICE, checks);
    expect(opened.proposal.action.issues.map((issue) => [issue.id, issue.blocking])).toEqual([
      ["check:f", true],
      ["check:w", false],
    ]);
    expect(validateProposal(opened.proposal, { readOnly: false }).map((issue) => issue.id)).toEqual(["check:f"]);
  });
});

describe("useOpenScheme, repeated id", () => {
  it("stops with a blocking issue when the session list refuses the id", async () => {
    const api = fakeFetch((url) => {
      if (url === `${DEV}/schemes/55`) return json(200, { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7 });
      if (url === `${DEV}/questionsets/scheme/55/saved`) return json(200, validSet());
      return json(404, {});
    });
    const begin = vi.fn();
    const stop = vi.fn<(stage: "Load" | "Act", issue: Issue, sources: unknown[]) => void>();
    const add = vi.fn((): number | undefined => undefined);
    const session = devSession();
    const { result } = renderHook(() =>
      useOpenScheme({ session, fetch: api.fetch, onSessionEnded: () => {}, loop: { begin, stop, add, say: vi.fn() } }),
    );
    await act(async () => {
      await result.current.open(CHOICE);
    });
    expect(add).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    const [stage, issue] = stop.mock.calls[0];
    expect(stage).toBe("Act");
    expect(issue.blocking).toBe(true);
    expect(issue.reason).toBe("The proposal has the id of an earlier proposal in this session.");
  });
});

describe("useOpenScheme, the scheme's insurers", () => {
  // Synthetic insurers in the list item shape of InsurersApi/Models/InsurerListItem.cs. Assist keeps the id and name.
  const INSURERS = [
    { insurerId: 12, masterAccountId: 7, name: "Synthetic insurer A", prefix: "SA", fullname: "Synthetic A Limited" },
    { insurerId: 14, masterAccountId: 7, name: "Synthetic insurer B", prefix: "SB", fullname: "Synthetic B Limited" },
  ];

  function pageOf(items: unknown[], totalItemCount = items.length) {
    return { skip: 0, size: 100, sortBy: "InsurerId", sortDirection: "ASC", totalItemCount, items };
  }

  function api(insurers: (url: string) => Response | Promise<Response>) {
    return fakeFetch((url) => {
      const parsed = new URL(url);
      const path = parsed.origin + parsed.pathname;
      if (path === `${DEV}/schemes/55`) return json(200, { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7 });
      if (path === `${DEV}/questionsets/scheme/55/saved`) return json(200, validSet());
      if (path === `${DEV}/questionsets/scheme/55/published`) return json(200, validSet());
      if (path === `${DEV}/datalookups/`) return json(200, { ...pageOf([{ dataLookupId: 41, displayName: "Synthetic list" }, { dataLookupId: 42, displayName: "Assist notes - scheme 55" }]), sortBy: null });
      if (path === `${DEV}/insurers/`) return insurers(url);
      return json(404, {});
    });
  }

  type Choice = typeof CHOICE | { schemeId: number; name: string; version: "published" };

  function hook(fake: ReturnType<typeof api>, onSessionEnded: () => void = () => {}) {
    const session = devSession();
    const loop = { begin: vi.fn(), stop: vi.fn(), add: vi.fn((): number | undefined => 1), say: vi.fn() };
    return renderHook(() => useOpenScheme({ session, fetch: fake.fetch, onSessionEnded, loop })).result;
  }

  async function openWith(fake: ReturnType<typeof api>, choice: Choice = CHOICE, onSessionEnded?: () => void) {
    const result = hook(fake, onSessionEnded);
    await act(async () => {
      await result.current.open(choice);
    });
    return result;
  }

  // The reads of the scheme's insurers: the calls with the schemes key. Plan Task 25 adds a read of the account's
  // insurers, with no schemes key.
  function insurerCalls(fake: ReturnType<typeof api>) {
    return fake.calls.filter((call) => call.url.startsWith(`${DEV}/insurers/`) && new URL(call.url).searchParams.has("schemes"));
  }

  function accountInsurerCalls(fake: ReturnType<typeof api>) {
    return fake.calls.filter((call) => call.url.startsWith(`${DEV}/insurers/`) && !new URL(call.url).searchParams.has("schemes"));
  }

  // Slice 13 Task 28. The model, the shortlist, and the validation of an answer list get this list.
  it("leaves the notes lookup out of the lookups of a scheme edit", async () => {
    const result = await openWith(api(() => json(200, pageOf([]))));
    expect(await result.current.editBase?.lookups).toMatchObject({ ok: true, list: [{ dataLookupId: 41, displayName: "Synthetic list" }] });
  });

  it("reads the insurers of the account with GET and no schemes key when the Saved set opens, and keeps the id and the name", async () => {
    const fake = api((url) => json(200, pageOf(new URL(url).searchParams.has("schemes") ? INSURERS.slice(0, 1) : INSURERS)));
    const result = await openWith(fake);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    const read = await base.accountInsurers;
    if (read.status !== "loaded") throw new Error("The account insurers did not load.");
    expect(read.list).toEqual([
      { insurerId: 12, name: "Synthetic insurer A" },
      { insurerId: 14, name: "Synthetic insurer B" },
    ]);
    expect(Number.isNaN(Date.parse(read.readAt))).toBe(false);
    const calls = accountInsurerCalls(fake);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("GET");
  });

  it("gives incomplete for an account list that does not join, and the scheme list and the open still load", async () => {
    const fake = api((url) => json(200, new URL(url).searchParams.has("schemes") ? pageOf(INSURERS) : pageOf(INSURERS, 5)));
    const result = await openWith(fake);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    expect(await base.accountInsurers).toEqual({ status: "incomplete" });
    expect((await base.insurers).status).toBe("loaded");
    expect(result.current.status).toBe("opened");
  });

  it("reads the insurers of the scheme with GET when the Saved set opens, and keeps the id and the name", async () => {
    const fake = api(() => json(200, pageOf(INSURERS)));
    const result = await openWith(fake);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    const read = await base.insurers;
    if (read.status !== "loaded") throw new Error("The insurers did not load.");
    expect(read.list).toEqual([
      { insurerId: 12, name: "Synthetic insurer A" },
      { insurerId: 14, name: "Synthetic insurer B" },
    ]);
    expect(Number.isNaN(Date.parse(read.readAt))).toBe(false);
    const calls = insurerCalls(fake);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0].url).searchParams.get("schemes")).toBe("55");
    expect(calls[0].init.method).toBe("GET");
  });

  it("gives incomplete when the count does not match the total, and the open and the lookups still load", async () => {
    const fake = api(() => json(200, pageOf(INSURERS, 5)));
    const result = await openWith(fake);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    expect(await base.insurers).toEqual({ status: "incomplete" });
    expect(result.current.status).toBe("opened");
    expect((await base.lookups).ok).toBe(true);
  });

  it("gives failed when the read fails, and the open and the lookups still load", async () => {
    const fake = api(() => json(500, {}));
    const result = await openWith(fake);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    expect(await base.insurers).toEqual({ status: "failed" });
    expect(result.current.status).toBe("opened");
    expect((await base.lookups).ok).toBe(true);
  });

  it("calls onSessionEnded and gives failed when the insurer read gets 401 in cookie mode", async () => {
    const fake = api(() => json(401, {}));
    const ended = vi.fn();
    const result = await openWith(fake, CHOICE, ended);
    const base = result.current.editBase;
    if (!base) throw new Error("No base.");
    expect(await base.insurers).toEqual({ status: "failed" });
    await act(async () => {});
    expect(ended).toHaveBeenCalled();
  });

  it("sends no further insurer page after a later open replaces the open", async () => {
    const held = deferred<Response>();
    const fake = api((url) => {
      const skip = Number(new URL(url).searchParams.get("Skip"));
      if (skip === 0) return held.promise;
      return json(200, { ...pageOf(INSURERS.slice(0, 1), 101), skip });
    });
    const result = hook(fake);
    await act(async () => {
      await result.current.open(CHOICE);
    });
    const first = result.current.editBase;
    if (!first) throw new Error("No base.");
    // The Published open does not read the insurers, so each insurer call below belongs to the first open.
    await act(async () => {
      await result.current.open({ ...CHOICE, version: "published" });
    });
    // The first page says that more pages follow.
    held.resolve(json(200, pageOf(Array.from({ length: 100 }, (_value, index) => ({ insurerId: index + 1, name: `Synthetic ${index + 1}` })), 101)));
    expect(await first.insurers).toEqual({ status: "failed" });
    expect(insurerCalls(fake).map((call) => new URL(call.url).searchParams.get("Skip"))).toEqual(["0"]);
  });

  it("does not read the insurers for the Published set, which a scheme edit does not use", async () => {
    const fake = api(() => json(200, pageOf(INSURERS)));
    const result = await openWith(fake, { ...CHOICE, version: "published" });
    expect(result.current.status).toBe("opened");
    expect(result.current.editBase).toBeUndefined();
    expect(insurerCalls(fake)).toEqual([]);
    expect(accountInsurerCalls(fake)).toEqual([]);
  });
});

// Plan Task 8 of slice 2a: freshBase reads the Saved set again for a base that a save made.
describe("useOpenScheme, freshBase", () => {
  const SAVED = `${DEV}/questionsets/scheme/55/saved`;

  // reply gives the answer to each read of the Saved set after the open, by its number from 1.
  function api(reply: (n: number) => Response | Promise<Response>) {
    let reads = 0;
    return fakeFetch((url) => {
      const parsed = new URL(url);
      const path = parsed.origin + parsed.pathname;
      if (path === `${DEV}/schemes/55`) return json(200, { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7 });
      if (path === SAVED) {
        reads += 1;
        return reads === 1 ? json(200, validSet()) : reply(reads - 1);
      }
      if (path === `${DEV}/datalookups/`) return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: 0, items: [] });
      if (path === `${DEV}/insurers/`) return json(200, { skip: 0, size: 100, sortBy: "InsurerId", sortDirection: "ASC", totalItemCount: 0, items: [] });
      return json(404, {});
    });
  }

  function savedReads(fake: ReturnType<typeof api>) {
    return fake.calls.filter((call) => call.url === SAVED);
  }

  // Open the Saved set, then make a base as a save does. A save base holds the save response, not a read.
  async function saveBase(fake: ReturnType<typeof api>, raw: Record<string, unknown> = validSet()) {
    const session = devSession();
    const loop = { begin: vi.fn(), stop: vi.fn(), add: vi.fn((): number | undefined => 1), say: vi.fn() };
    const { result } = renderHook(() => useOpenScheme({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop }));
    await act(async () => {
      await result.current.open(CHOICE);
    });
    const opened = result.current.editBase;
    if (!opened) throw new Error("No base.");
    let saved: ReturnType<typeof result.current.replaceBase>;
    act(() => {
      saved = result.current.replaceBase(opened, opened.set, raw);
    });
    if (!saved!) throw new Error("No save base.");
    return { result, opened, saved: saved! };
  }

  // The set with one more page, so the read differs from the save response.
  function withExtraPage(): Record<string, unknown> {
    const set = validSet() as { questionPages: Record<string, unknown>[] };
    set.questionPages = [...set.questionPages, { ...set.questionPages[0], questionPageId: "PageExtra", questions: [], validators: [], questionTriggers: [] }];
    return set;
  }

  it("sends no read for the base of an open", async () => {
    const fake = api(() => json(200, validSet()));
    const { result, opened } = await saveBase(fake);
    // The open base is no longer the open base after the save, so it gives changed and sends nothing.
    await act(async () => {
      expect(await result.current.freshBase(opened)).toEqual({ kind: "changed" });
    });
    expect(savedReads(fake)).toHaveLength(1);
  });

  it("keeps the base when the read equals the save response, and gives the read as a source", async () => {
    const fake = api(() => json(200, validSet()));
    const { result, saved } = await saveBase(fake);
    let outcome: Awaited<ReturnType<typeof result.current.freshBase>> | undefined;
    await act(async () => {
      outcome = await result.current.freshBase(saved);
    });
    if (outcome?.kind !== "read") throw new Error("No read.");
    expect(outcome.base).toBe(saved);
    expect(result.current.editBase).toBe(saved);
    expect(result.current.isOpenBase(saved)).toBe(true);
    expect(outcome.source?.size.pages).toBe(3);
    expect(Number.isNaN(Date.parse(outcome.source?.readAt ?? ""))).toBe(false);
    // A second call gives the same base and sends no second read.
    await act(async () => {
      expect((await result.current.freshBase(saved)).kind).toBe("read");
    });
    expect(savedReads(fake)).toHaveLength(2);
  });

  it("makes a read that differs the open base", async () => {
    const fake = api(() => json(200, withExtraPage()));
    const { result, saved } = await saveBase(fake);
    let outcome: Awaited<ReturnType<typeof result.current.freshBase>> | undefined;
    await act(async () => {
      outcome = await result.current.freshBase(saved);
    });
    if (outcome?.kind !== "read") throw new Error("No read.");
    expect(outcome.base).not.toBe(saved);
    expect(result.current.editBase).toBe(outcome.base);
    expect(outcome.base.set.questionPages).toHaveLength(4);
    expect(outcome.source?.size.pages).toBe(4);
  });

  it("shares one read between two calls while the read runs", async () => {
    const held = deferred<Response>();
    const fake = api(() => held.promise);
    const { result, saved } = await saveBase(fake);
    const first = result.current.freshBase(saved);
    const second = result.current.freshBase(saved);
    await act(async () => {
      held.resolve(json(200, validSet()));
      expect((await first).kind).toBe("read");
      expect((await second).kind).toBe("read");
    });
    expect(savedReads(fake)).toHaveLength(2);
  });

  it("reads again after a failed read, and the second read gives the base", async () => {
    const fake = api((n) => (n === 1 ? json(500, {}) : json(200, validSet())));
    const { result, saved } = await saveBase(fake);
    await act(async () => {
      expect(await result.current.freshBase(saved)).toEqual({ kind: "failed", detail: "SchemeServe returned status 500." });
    });
    await act(async () => {
      expect((await result.current.freshBase(saved)).kind).toBe("read");
    });
    expect(savedReads(fake)).toHaveLength(3);
  });

  it("gives changed when the read lands after a new open, and keeps the base of the new open", async () => {
    const held = deferred<Response>();
    const fake = api((n) => (n === 1 ? held.promise : json(200, validSet())));
    const { result, saved } = await saveBase(fake);
    const read = result.current.freshBase(saved);
    await act(async () => {
      await result.current.open(CHOICE);
    });
    const reopened = result.current.editBase;
    await act(async () => {
      held.resolve(json(200, withExtraPage()));
      expect(await read).toEqual({ kind: "changed" });
    });
    expect(result.current.editBase).toBe(reopened);
  });

  it("gives changed and makes no new base when a retire comes during the read", async () => {
    const held = deferred<Response>();
    const fake = api((n) => (n === 1 ? held.promise : json(200, validSet())));
    const { result, saved } = await saveBase(fake);
    const read = result.current.freshBase(saved);
    act(() => {
      result.current.retireBase(saved);
    });
    await act(async () => {
      // A read served after an unclear save differs from the save response.
      held.resolve(json(200, withExtraPage()));
      expect(await read).toEqual({ kind: "changed" });
    });
    expect(result.current.editBase).toBe(saved);
    expect(result.current.isOpenBase(saved)).toBe(false);
  });

  it("gives changed at once on a new open while the read hangs", async () => {
    const fake = api((n) => (n === 1 ? new Promise<Response>(() => {}) : json(200, validSet())));
    const { result, saved } = await saveBase(fake);
    const read = result.current.freshBase(saved);
    await act(async () => {
      await result.current.open(CHOICE);
    });
    await act(async () => {
      expect(await read).toEqual({ kind: "changed" });
    });
  });

  it("gives changed, not failed, when the read throws after a new open", async () => {
    const held = deferred<Response>();
    const fake = api((n) => (n === 1 ? held.promise.then(() => ({ get status(): number { throw new Error("Odd reply"); } }) as unknown as Response) : json(200, validSet())));
    const { result, saved } = await saveBase(fake);
    const read = result.current.freshBase(saved);
    await act(async () => {
      await result.current.open(CHOICE);
      held.resolve(json(200, {}));
      expect(await read).toEqual({ kind: "changed" });
    });
  });
});
