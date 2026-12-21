import { describe, expect, it } from "vitest";
import { ADD_MANIFEST, addPlan, PAGE_KEY, PUBLISHED_SET, RULE_60_KEY, SAVED_SET, TARGET_PAGE_A, TARGET_WITH_SETS } from "../../../test/add-pages";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { ADD_PAGES_TEXT, addedPageKey, withSavedPageRenames } from "./add-pages";
import { addEntry, emptyImportMap } from "./import-map";
import { PLAN_TEXT, planUnitKey, type ImportPlan } from "./import-plan";

// Slice 10 Task 18: the plan of an import into an existing scheme that adds the pages that the target does not have.
// Every value is synthetic (test/add-pages.ts).

const RENAMED = { pageRenames: { Limit: "LimitNew" }, questionNamesScheme: TARGET_SCHEME_ID };
const SET_KEY = planUnitKey({ kind: "question-set", sourceId: 900 });

function step(plan: ImportPlan, kind: string) {
  return plan.steps.find((item) => item.kind === kind);
}

function openFor(plan: ImportPlan, key: string) {
  return plan.blocked.find((unit) => unit.key === key)?.open ?? [];
}

describe("buildImportPlan: add pages to an existing scheme", () => {
  it("adds each new page in one step, then Publish, and leaves out each page of the target with the existing reason", () => {
    const plan = addPlan({ edits: { ...RENAMED, publish: true } });
    const save = step(plan, "question-set");
    expect(save).toMatchObject({ key: "add-pages", included: true, count: 3 });
    expect(save?.title).toBe(`Add 3 pages to the question set of scheme ${TARGET_SCHEME_ID}`);
    expect(step(plan, "publish")).toMatchObject({ included: true });
    for (const id of ["PageA", "PageB"]) expect(plan.leftOut.find(({ key }) => key === PAGE_KEY(id))).toMatchObject({ by: "target", reason: PLAN_TEXT.existingSet });
    expect(plan.leftOut.find(({ key }) => key === SET_KEY)).toMatchObject({ by: "target" });
    for (const id of ["PageFirst", "PageNew1", "PageNew2"]) expect(plan.leftOut.map(({ key }) => key)).not.toContain(PAGE_KEY(id));
    expect(plan.addedPages?.pages.map(({ key }) => key)).toEqual(["PageFirst", "PageNew1", "PageNew2"].map(PAGE_KEY));
    expect(plan.ready).toBe(true);
  });

  it("says that the new pages are saved and not live when the person leaves out Publish", () => {
    const plan = addPlan({ edits: RENAMED });
    expect(step(plan, "publish")).toMatchObject({ included: false, leftOut: { by: "off", reason: PLAN_TEXT.pagesNotLive } });
    expect(plan.ready).toBe(true);
  });

  it("has no add step and no Publish when the target has every page", () => {
    const all = { ...structuredClone(SAVED_SET), questionPages: ["PageFirst", "PageA", "PageNew1", "PageB", "PageNew2"].map((id) => ({ questionPageId: id, questions: [] })) };
    const plan = addPlan({ edits: { publish: true, leftOutUnits: [RULE_60_KEY] }, scheme: { ...TARGET_WITH_SETS, sets: { saved: all, published: all } } });
    expect(step(plan, "question-set")).toBeUndefined();
    expect(step(plan, "publish")).toBeUndefined();
    const onlyTarget = addPlan({ edits: { leftOutUnits: ["PageFirst", "PageNew1", "PageNew2"].map(PAGE_KEY) } });
    // The person left out each new page: the add step is left out, and nothing is published.
    expect(step(onlyTarget, "question-set")?.included).toBe(false);
  });

  it("blocks each new page when the target has edits that are not published", () => {
    const published = { ...structuredClone(PUBLISHED_SET), questionPages: [TARGET_PAGE_A] };
    const plan = addPlan({ edits: RENAMED, scheme: { ...TARGET_WITH_SETS, sets: { saved: SAVED_SET, published } } });
    expect(plan.ready).toBe(false);
    for (const id of ["PageFirst", "PageNew1", "PageNew2"]) {
      expect(openFor(plan, PAGE_KEY(id)).map(({ reason }) => reason)).toContain(ADD_PAGES_TEXT.unpublished(TARGET_SCHEME_ID, ["page PageB"]));
    }
  });

  it("blocks the page with a question name of the target until the person gives a new name", () => {
    const plan = addPlan();
    expect(plan.addedPages?.clashes).toEqual([{ page: PAGE_KEY("PageNew2"), pageLabel: "PageNew2", name: "Limit" }]);
    expect(openFor(plan, PAGE_KEY("PageNew2")).map(({ reason }) => reason)).toContain(ADD_PAGES_TEXT.clash("Limit", TARGET_SCHEME_ID));
    expect(plan.ready).toBe(false);
    expect(addPlan({ edits: RENAMED }).ready).toBe(true);
  });

  it("uses a new name that the import map saved for the target scheme", () => {
    const map = withSavedPageRenames(emptyImportMap(ADD_MANIFEST.bundleId, "dev"), TARGET_SCHEME_ID, { Limit: "LimitNew" });
    const plan = addPlan({ map });
    expect(plan.addedPages?.renames).toEqual({ Limit: "LimitNew" });
    expect(plan.ready).toBe(true);
  });

  it("gives a rule that tests a question of a new page the new name, and no question-name choice", () => {
    const plan = addPlan({ edits: { ...RENAMED, publish: true } });
    expect(plan.questions?.map).toEqual({ Limit: "LimitNew" });
    expect(plan.questions?.rows).toEqual([]);
    expect(openFor(plan, RULE_60_KEY)).toEqual([]);
    // The rules step runs after the add step and after Publish.
    const rules = step(plan, "rules");
    expect(rules?.dependsOn).toEqual(expect.arrayContaining([step(plan, "question-set")!.n, step(plan, "publish")!.n]));
    expect(step(plan, "question-set")?.notes).toContain(ADD_PAGES_TEXT.renamedNote("Limit", "LimitNew", "PageNew2"));
  });

  it("does not add again a page that the import map records as added, and offers only Publish while it is not published", () => {
    const saved = { ...structuredClone(SAVED_SET), questionPages: [...(SAVED_SET.questionPages as unknown[])] };
    (saved.questionPages as unknown[]).splice(1, 0, { questionPageId: "PageNew1", questions: [] });
    let map = addEntry(emptyImportMap(ADD_MANIFEST.bundleId, "dev"), { key: addedPageKey("PageNew1"), idKind: "page", sourceId: "PageNew1", name: "PageNew1", targetId: TARGET_SCHEME_ID, how: "created" });
    map = withSavedPageRenames(map, TARGET_SCHEME_ID, { Limit: "LimitNew" });
    const plan = addPlan({ map, edits: { publish: true }, scheme: { ...TARGET_WITH_SETS, sets: { saved, published: PUBLISHED_SET } } });
    expect(plan.addedPages?.pages.map(({ key }) => key)).toEqual(["PageFirst", "PageNew2"].map(PAGE_KEY));
    expect(plan.addedPages?.pending.map(({ key }) => key)).toEqual([PAGE_KEY("PageNew1")]);
    expect(plan.ready).toBe(true);

    const pendingOnly = addPlan({
      map,
      edits: { publish: true, leftOutUnits: ["PageFirst", "PageNew2"].map(PAGE_KEY) },
      scheme: { ...TARGET_WITH_SETS, sets: { saved, published: PUBLISHED_SET } },
    });
    expect(step(pendingOnly, "publish")?.included).toBe(true);
    expect(pendingOnly.issues.map(({ id }) => id)).not.toContain("import:nothing");
  });

  it("keeps the slice 10 behaviour when Assist has no sets of the target", () => {
    const plan = addPlan({ scheme: TARGET_SCHEME });
    for (const id of ["PageFirst", "PageNew1", "PageNew2"]) expect(plan.leftOut.find(({ key }) => key === PAGE_KEY(id))).toMatchObject({ by: "target" });
    expect(plan.addedPages).toBeUndefined();
  });
});
