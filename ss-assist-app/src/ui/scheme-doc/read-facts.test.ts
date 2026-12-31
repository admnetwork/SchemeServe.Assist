// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/chat-reads";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { endorsement, noteFor, notesLookup, ofKind, ok, ratingEntry, rawRating, refer, template } from "../../../test/scheme-facts";
import { writeReach } from "../../../test/write-reach";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { getEndorsementRecords } from "../../client/library";
import type { OpenScheme } from "../../domain/chat/tool";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { setCounts } from "../../jobs/scheme/question-counts";
import { loadRules } from "../../jobs/rules/useRules";
import { readSchemeFacts, type FactsOptions, type FactsProgress } from "./read-facts";

// The reads of the scheme facts on a fake SchemeServe that pages as Core does. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME: OpenScheme = { schemeId: 40001, name: "Synthetic shops", version: "saved" };

// A PagedList route of Core: at most 100 items a page.
const paged = (items: readonly unknown[]): FetchHandler => (url) => {
  const query = new Map([...new URL(url).searchParams].map(([name, value]) => [name.toLowerCase(), value]));
  const skip = Number(query.get("skip") ?? 0);
  return json(200, { totalItemCount: items.length, items: items.slice(skip, skip + Math.min(100, Number(query.get("size") ?? 20))) });
};

const RATING_LIST = (ids: readonly number[]) => [{ schemeId: 40001, recordTypes: { FirstPremium: { main: ids.map((ratingId) => ratingEntry(ratingId)), riskGroups: {} } } }];
const range = (length: number, from = 1) => Array.from({ length }, (_, index) => from + index);

function setup(extra: Record<string, FetchHandler> = {}, options: Partial<FactsOptions> = {}) {
  const table: Record<string, FetchHandler> = {
    "/questionsets/scheme/40001/saved": () => json(200, validSet()),
    "/questionsets/scheme/40001/published": () => json(200, validSet()),
    "/rules/": () => json(200, range(130, 5000).map((id) => refer(id))),
    "/insurers/": paged([{ insurerId: 5, name: "Synthetic Fire" }, { insurerId: 41, name: "Synthetic Mutual" }]),
    "/endorsements/": paged(range(230).map((id) => endorsement(id))),
    "/documenttemplates/": paged(range(120).map((id) => template(id))),
    "/ratings/": paged(RATING_LIST(range(12, 901))),
    "/datalookups/": paged(range(150).map((id) => ({ dataLookupId: id, displayName: `Synthetic list ${id}` }))),
    "/riskgroups/scheme/40001": () => json(200, []),
    ...extra,
  };
  const rating: FetchHandler = (url) => json(200, rawRating(Number(url.split("/").at(-1)), [], []));
  let open = 0;
  let most = 0;
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const handler = table[pathname] ?? (/^\/ratings\/\d+$/.test(pathname) ? rating : () => json(404, {}));
    const reply = await handler(url, init);
    open -= 1;
    return reply;
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const client = createApiClient(session, { fetch: fake.fetch });
  const read = (more: Partial<FactsOptions> = {}) =>
    readSchemeFacts({ client, environment: "dev", scheme: SCHEME, readNotes: async () => ok({ lookup: null }), isCurrent: () => true, ...options, ...more });
  return { fake, client, session, read, most: () => most };
}

async function loaded(run: ReturnType<typeof setup>, more: Partial<FactsOptions> = {}) {
  const outcome = await run.read(more);
  if (outcome.kind !== "read") throw new Error(outcome.kind);
  return outcome.facts;
}

describe("the read of the scheme facts", () => {
  it("reads every page of each list, and gives the counts of the views", async () => {
    const run = setup();
    const facts = await loaded(run);
    expect(facts.gaps).toEqual([]);
    expect(facts.counts).toMatchObject({ rules: 130, endorsements: 230, documents: 120, ratings: 12, insurers: 2 });

    const view = await loadRules(run.client, run.session.identity, { schemeId: 40001, name: "", insurerIds: [5, 41], openId: "" }, () => true);
    if (view.kind !== "loaded") throw new Error(view.kind);
    expect(facts.counts.rules).toBe(view.data.total);
    const library = await getEndorsementRecords(run.client, 40001);
    expect(library).toMatchObject({ ok: true, data: { reported: facts.counts.endorsements } });
    const parsed = parseQuestionSet(validSet());
    if (!parsed.ok) throw new Error("The fixture does not parse.");
    expect(`${facts.counts.pages} pages, ${facts.counts.questions} questions`).toBe(setCounts(parsed.set, true));
  });

  it("sends GET only, for this scheme, to the environment of the session", async () => {
    const run = setup();
    await loaded(run);
    for (const { url, init } of run.fake.calls) {
      expect(init.method).toBe("GET");
      expect(new URL(url).origin).toBe(DEV);
      if (/scheme/i.test(url.replace(DEV, ""))) expect(url).toContain("40001");
    }
    expect(run.fake.calls.some(({ url }) => url.includes("/datalookups"))).toBe(false);
  });

  it("reaches no write in its code", () => {
    const texts = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });
    // The keys are relative to this folder: "../../x", "../x" for src/ui, and "./x" for this folder.
    const files = Object.fromEntries(
      Object.entries(texts).flatMap(([key, source]) => {
        const path = key.startsWith("../../") ? key.slice(6) : key.startsWith("../") ? `ui/${key.slice(3)}` : `ui/scheme-doc/${key.slice(2)}`;
        return /\.test\.tsx?$/.test(path) ? [] : [[path, source]];
      }),
    );
    expect(Object.keys(files)).toContain("ui/scheme-doc/read-facts.ts");
    expect(writeReach(files, ["ui/scheme-doc/read-facts.ts"])).toEqual([]);
  });

  it("sends four requests at one time at most", async () => {
    const run = setup({ "/ratings/": paged(RATING_LIST(range(60, 901))) });
    expect((await loaded(run)).counts.ratings).toBe(60);
    expect(run.most()).toBe(4);
  });

  it("reads the Published set once when it is the open version", async () => {
    const run = setup();
    await loaded(run, { scheme: { ...SCHEME, version: "published" } });
    expect(run.fake.calls.filter(({ url }) => url.includes("/questionsets/"))).toHaveLength(1);
  });

  it("reads the names that the items need, and no others", async () => {
    const set = validSet() as { questionPages: { questions: { fileLookup?: string }[] }[] };
    set.questionPages[0].questions[0].fileLookup = "149";
    const run = setup({
      "/questionsets/scheme/40001/saved": () => json(200, set),
      "/rules/": () => json(200, [refer(1, 60)]),
      "/insurers/60": () => json(200, { insurerId: 60, name: "Synthetic Marine" }),
    });
    const facts = await loaded(run);
    expect(ofKind(facts, "lookup").map(({ data }) => data)).toEqual([{ id: 149, name: "Synthetic list 149" }]);
    expect(ofKind(facts, "rule")[0].data.insurer).toBe("Synthetic Marine");
    expect(facts.gaps).toEqual([]);
  });

  it("gives a gap for a list that fails, and reads the others", async () => {
    const run = setup({ "/endorsements/": () => json(500, {}), "/insurers/": paged([{ insurerId: "x" }]) });
    const facts = await loaded(run);
    expect(facts.counts).toMatchObject({ endorsements: null, insurers: null, rules: 130 });
    expect(facts.gaps.map(({ part }) => part)).toEqual(["insurers", "insurers", "insurers", "endorsements"]);
    // Without the list, Assist asks for each insurer that an item names. This SchemeServe does not have them.
    expect(facts.gaps.map(({ source }) => source?.id)).toEqual([undefined, "5", "41", undefined]);
  });

  it("sends no more calls after a 429, and gives a gap for each part that is missing", async () => {
    const run = setup({ "/ratings/": paged(RATING_LIST(range(40, 901))), "/ratings/901": () => json(429, {}) });
    const facts = await loaded(run);
    expect(facts.counts.ratings).toBe(40);
    const sent = run.fake.calls.filter(({ url }) => /\/ratings\/\d+$/.test(url)).length;
    expect(sent).toBeLessThan(10);
    expect(facts.gaps.filter(({ source }) => source?.kind === "rating")).toHaveLength(40 - sent + 1);
  });

  it("gives the notes to the facts", async () => {
    const asked: number[] = [];
    const facts = await loaded(setup(), {
      readNotes: async (_api, schemeId) => {
        asked.push(schemeId);
        return notesLookup(noteFor("rule", "5003"));
      },
    });
    expect(asked).toEqual([40001]);
    expect(ofKind(facts, "note").map(({ source }) => source.id)).toEqual(["5003"]);
  });
});

describe("the end of the read", () => {
  it("sends nothing when nobody needs it", async () => {
    const run = setup();
    expect(await run.read({ isCurrent: () => false })).toEqual({ kind: "cancelled" });
    expect(run.fake.calls).toEqual([]);
  });

  it("gives no facts when another scheme opens during the read", async () => {
    const hold = deferred<void>();
    let openId = 1;
    const run = setup({ "/rules/": async () => (await hold.promise, json(200, [refer(1)])) });
    const reading = run.read({ isCurrent: () => openId === 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    openId = 2;
    const before = run.fake.calls.length;
    hold.resolve();
    expect(await reading).toEqual({ kind: "cancelled" });
    expect(run.fake.calls).toHaveLength(before);
  });

  it("gives no facts when the last read ends after the change", async () => {
    let current = true;
    const run = setup();
    const reading = run.read({ isCurrent: () => current, readNotes: async () => ((current = false), ok({ lookup: null })) });
    expect(await reading).toEqual({ kind: "cancelled" });
  });

  it("tells that the session ended", async () => {
    expect(await setup({ "/endorsements/": () => json(401, {}) }).read()).toEqual({ kind: "session-ended" });
  });

  it("tells that the session ended during the read of the notes", async () => {
    expect(await setup().read({ readNotes: async () => ({ ok: false, kind: "session-ended" }) })).toEqual({ kind: "session-ended" });
  });

  it("does not hide an error of the code", async () => {
    await expect(setup().read({ readNotes: async () => Promise.reject(new TypeError("synthetic")) })).rejects.toThrow("synthetic");
  });
});

describe("the progress", () => {
  it("goes up to the total, and names each part", async () => {
    const seen: FactsProgress[] = [];
    await loaded(setup(), { onProgress: (progress) => seen.push(progress) });
    const done = seen.map((progress) => progress.done);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(seen.at(-1)).toMatchObject({ done: seen.at(-1)?.total });
    // Each rating counts, because a scheme can have many of them.
    expect(seen.at(-1)?.total).toBeGreaterThan(12);
    expect(new Set(seen.map(({ part }) => part))).toEqual(new Set(["the question set", "the rules", "the insurers", "the endorsements", "the documents", "the ratings", "the notes"]));
  });
});
