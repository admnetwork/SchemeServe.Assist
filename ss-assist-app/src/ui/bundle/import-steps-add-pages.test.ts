import { describe, expect, it } from "vitest";
import { ADD_MANIFEST, ADD_RECORDS, addPlan, addReview, PUBLISHED_SET, SAVED_SET, TARGET_PAGE_A, TARGET_PAGE_B, TARGET_TRIGGER } from "../../../test/add-pages";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { ADD_PAGES_TEXT, addedPageKey, publishedPageKey, savedPageRenames } from "../../domain/bundle/add-pages";
import { importProposal, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { addEntry, emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { mappingKey } from "../../domain/bundle/mapping";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 18: the steps that add pages to an existing scheme, with a fake Core on dev. The target scheme 1501 has
// pages PageA and PageB, and its saved set equals its published set. Every value is synthetic (test/add-pages.ts).

type Json = Record<string, unknown>;

function fakeCore(saved: Json = structuredClone(SAVED_SET), published: Json = structuredClone(PUBLISHED_SET)) {
  const state = { saved, published, nextSet: 80, nextRule: 70001 };
  const rules = new Map<number, Json>();
  const posts: { path: string; body: unknown }[] = [];
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let match: RegExpExecArray | null;
    if (method === "POST") {
      const body = init.body === undefined || init.body === null ? undefined : (JSON.parse(String(init.body)) as Json);
      posts.push({ path: pathname, body });
      if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}/`) {
        state.saved = { ...structuredClone(body as Json), schemeId: TARGET_SCHEME_ID, questionSetId: state.nextSet++, masterAccountId: 4471 };
        return json(200, state.saved);
      }
      if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}:publish`) {
        state.published = { ...structuredClone(state.saved), questionSetId: state.nextSet++ };
        return json(200, { questionSetId: state.published.questionSetId });
      }
      if (pathname === "/rules/") {
        const id = state.nextRule++;
        rules.set(id, { ...(body as Json), ruleId: id });
        return json(200, rules.get(id));
      }
      return json(404, {});
    }
    if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}/saved`) return json(200, state.saved);
    if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}/published`) return json(200, state.published);
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts, state };
}

const RENAMED: Partial<ImportEdits> = { pageRenames: { Limit: "LimitNew" }, questionNamesScheme: TARGET_SCHEME_ID, publish: true, onlyLoaded: true };

// `given` runs a plan that an earlier call built, as a Confirm again in the same session does.
async function run(core: ReturnType<typeof fakeCore>, edits: Partial<ImportEdits> = RENAMED, map: ImportMap = emptyImportMap(ADD_MANIFEST.bundleId, "dev"), given?: ImportPlan) {
  const plan = given ?? addPlan({ edits, map });
  if (!plan.ready) throw new Error(`the plan is not ready: ${JSON.stringify(plan.issues)}`);
  const proposal = importProposal(plan, { manifest: ADD_MANIFEST, accountId: 4471, sources: [], notRead: [] });
  let saved = map;
  const built = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan,
    manifest: ADD_MANIFEST,
    records: ADD_RECORDS,
    review: addReview(),
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map,
    onMap: (next) => {
      saved = next;
      return true;
    },
    settingsReadable: true,
  });
  if (!built.ok) throw new Error(built.reason);
  const { result } = await runSteps(proposal.change.steps, built.runs, (step) => step.included);
  return { plan, result, map: saved };
}

const ids = (set: Json) => (set.questionPages as Json[]).map((item) => item.questionPageId);
const saves = (core: ReturnType<typeof fakeCore>) => core.posts.filter(({ path }) => path === `/questionsets/scheme/${TARGET_SCHEME_ID}/`);
const publishes = (core: ReturnType<typeof fakeCore>) => core.posts.filter(({ path }) => path.endsWith(":publish"));

describe("importRuns: add pages to an existing scheme", () => {
  it("saves the target set with the new pages, publishes it, and then creates the rule with the new name", async () => {
    const core = fakeCore();
    const { plan, result, map } = await run(core);
    expect(plan.steps.map(({ kind }) => kind)).toEqual(["question-set", "publish", "rules"]);
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done", "done"]);
    expect(saves(core)).toHaveLength(1);
    const body = saves(core)[0].body as Json;
    expect(ids(body)).toEqual(["PageFirst", "PageA", "PageNew1", "PageB", "PageNew2"]);
    expect((body.questionPages as Json[])[1]).toEqual(TARGET_PAGE_A);
    expect((body.questionPages as Json[])[3]).toEqual(TARGET_PAGE_B);
    expect((body.pageTriggers as Json[])[0]).toEqual(TARGET_TRIGGER);
    expect(body.riskGroups).toEqual(SAVED_SET.riskGroups);
    expect(publishes(core)).toHaveLength(1);
    // The rule tests the new name of Limit, after Publish.
    const rule = core.posts.find(({ path }) => path === "/rules/")?.body as Json;
    expect(((rule.conditions as Json[])[0].parameters as Json[]).map(({ value }) => value)).toEqual(["LimitNew", "Flood"]);
    expect(core.posts.map(({ path }) => path)).toEqual([`/questionsets/scheme/${TARGET_SCHEME_ID}/`, `/questionsets/scheme/${TARGET_SCHEME_ID}:publish`, "/rules/"]);
    // The map records each added page, its publish, and the new name.
    for (const id of ["PageFirst", "PageNew1", "PageNew2"]) {
      expect(entryOf(map, addedPageKey(id))).toMatchObject({ idKind: "page", targetId: TARGET_SCHEME_ID, how: "created" });
      expect(entryOf(map, publishedPageKey(id))).toBeDefined();
    }
    expect(savedPageRenames(map, TARGET_SCHEME_ID)).toEqual({ Limit: "LimitNew" });
    expect(entryOf(map, mappingKey("rule", 60))?.how).toBe("created");
  });

  it("stops and writes nothing when the saved set of the target changed after the proposal", async () => {
    const core = fakeCore();
    const plan = addPlan({ edits: RENAMED });
    core.state.saved = { ...core.state.saved, pageTriggers: [] };
    const proposal = importProposal(plan, { manifest: ADD_MANIFEST, accountId: 4471, sources: [], notRead: [] });
    const built = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan,
      manifest: ADD_MANIFEST,
      records: ADD_RECORDS,
      review: addReview(),
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map: emptyImportMap(ADD_MANIFEST.bundleId, "dev"),
      onMap: () => true,
      settingsReadable: true,
    });
    if (!built.ok) throw new Error(built.reason);
    const { result } = await runSteps(proposal.change.steps, built.runs, (step) => step.included);
    expect(result.steps[0].state).toBe("failed");
    expect(result.steps[0].message).toContain(ADD_PAGES_TEXT.changed(TARGET_SCHEME_ID));
    expect(core.posts).toEqual([]);
  });

  it("saves and does not publish when the person leaves out Publish", async () => {
    const core = fakeCore();
    const { result, map } = await run(core, { ...RENAMED, publish: false });
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "not run", "done"]);
    expect(saves(core)).toHaveLength(1);
    expect(publishes(core)).toHaveLength(0);
    expect(entryOf(map, addedPageKey("PageNew1"))).toBeDefined();
    expect(entryOf(map, publishedPageKey("PageNew1"))).toBeUndefined();
  });

  it("does not save again in a run after the save, and checks the pages that the map records", async () => {
    const core = fakeCore();
    const first = await run(core, { ...RENAMED, publish: false });
    const again = await run(core, { ...RENAMED, publish: false }, first.map, first.plan);
    expect(again.result.steps[0].state).toBe("done");
    expect(saves(core)).toHaveLength(1);
  });

  it("does not publish when the saved set holds an edit that is not one of the new pages", async () => {
    const core = fakeCore();
    const plan = addPlan({ edits: RENAMED });
    const proposal = importProposal(plan, { manifest: ADD_MANIFEST, accountId: 4471, sources: [], notRead: [] });
    const runs = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan,
      manifest: ADD_MANIFEST,
      records: ADD_RECORDS,
      review: addReview(),
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map: emptyImportMap(ADD_MANIFEST.bundleId, "dev"),
      onMap: () => true,
      settingsReadable: true,
    });
    if (!runs.ok) throw new Error(runs.reason);
    // Run the save, then change a page of the target, then run Publish.
    const saveOutcome = await runs.runs[0].run();
    expect(saveOutcome.state).toBe("done");
    const pages = structuredClone(core.state.saved.questionPages as Json[]);
    pages[1] = { ...pages[1], pageTitle: "Changed by a person" };
    core.state.saved = { ...core.state.saved, questionPages: pages };
    const publishOutcome = await runs.runs[1].run();
    expect(publishOutcome.state).toBe("failed");
    expect(publishOutcome.message).toContain(ADD_PAGES_TEXT.unpublished(TARGET_SCHEME_ID, ["page PageA"]));
    expect(publishes(core)).toHaveLength(0);
    expect(proposal.change.steps).toHaveLength(3);
  });

  it("stops at run time and saves nothing when the basis has no risk groups", async () => {
    const noGroups = { ...structuredClone(SAVED_SET), riskGroups: [] };
    const core = fakeCore(structuredClone(noGroups));
    const plan = addPlan({ edits: RENAMED });
    const given: ImportPlan = { ...plan, addedPages: plan.addedPages && { ...plan.addedPages, basis: noGroups } };
    const { result } = await run(core, RENAMED, emptyImportMap(ADD_MANIFEST.bundleId, "dev"), given);
    expect(result.steps[0].state).toBe("failed");
    expect(result.steps[0].message).toContain(ADD_PAGES_TEXT.riskGroupsUnread(TARGET_SCHEME_ID));
    expect(core.posts).toEqual([]);
  });

  // Review O1: the map names PageNew1 as added and published, and someone discarded it in SchemeServe since.
  it("adds again and publishes a page that the map names as added when the saved set does not have it", async () => {
    const core = fakeCore();
    let map = emptyImportMap(ADD_MANIFEST.bundleId, "dev");
    map = addEntry(map, { key: addedPageKey("PageNew1"), idKind: "page", sourceId: "PageNew1", name: "PageNew1", targetId: TARGET_SCHEME_ID, how: "created" });
    map = addEntry(map, { key: publishedPageKey("PageNew1"), idKind: "question-set", sourceId: null, name: "Publish of page PageNew1", targetId: 60, how: "created" });
    const { result, map: after } = await run(core, RENAMED, map);
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done", "done"]);
    expect(ids(saves(core)[0].body as Json)).toContain("PageNew1");
    expect(publishes(core)).toHaveLength(1);
    expect(entryOf(after, publishedPageKey("PageNew1"))?.targetId).toBe(core.state.published.questionSetId);
  });

  it("puts each source id through the import map: the lookup of a new page has its target id", async () => {
    const core = fakeCore();
    await run(core);
    const body = saves(core)[0].body as Json;
    const flood = ((body.questionPages as Json[])[2].questions as Json[])[0];
    expect(flood.fileLookup).toBe(String(3 + OFFSET));
  });
});
