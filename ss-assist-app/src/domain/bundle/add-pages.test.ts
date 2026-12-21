import { describe, expect, it } from "vitest";
import {
  BUNDLE_PAGE_NEW1,
  PAGE_KEY,
  PAGE_RECORDS,
  page,
  pageRecord,
  PUBLISHED_SET,
  question,
  SAVED_SET,
  SETTINGS_RECORD,
  TARGET_PAGE_A,
  TARGET_PAGE_B,
  TARGET_TRIGGER,
} from "../../../test/add-pages";
import { OFFSET } from "../../../test/import-plan";
import { TARGET_SCHEME_ID } from "../../../test/target-scheme";
import {
  ADD_PAGES_TEXT,
  addedPageKey,
  addPagesSaveBody,
  checkAddedPages,
  planAddedPages,
  publishedPageKey,
  sameSaveFields,
  savedPageRenames,
  unpublishedParts,
  withSavedPageRenames,
  type AddPagesInput,
} from "./add-pages";
import { emptyImportMap, parseImportMap } from "./import-map";
import type { BundleRecord } from "./types";

// Slice 10 Task 18: the pure part of "Add pages to an existing scheme". Every value is synthetic (test/add-pages.ts).

type Json = Record<string, unknown>;

const PAGES = PAGE_RECORDS.map((record) => ({ key: PAGE_KEY(String(record.unit.sourceId)), record }));

function input(over: Partial<AddPagesInput> = {}): AddPagesInput {
  return {
    schemeId: TARGET_SCHEME_ID,
    pages: PAGES,
    settings: SETTINGS_RECORD,
    saved: SAVED_SET,
    published: PUBLISHED_SET,
    leftOut: new Set(),
    added: new Set(),
    publishedByMap: new Set(),
    renames: {},
    ...over,
  };
}

const NEW_KEYS = ["PageFirst", "PageNew1", "PageNew2"].map(PAGE_KEY);
const resolve = (idKind: string, sourceId: unknown) => (idKind === "lookup" && sourceId === 3 ? 3 + OFFSET : undefined);

function pageIds(body: { questionPages: unknown[] }): string[] {
  return body.questionPages.map((item) => String((item as Json).questionPageId));
}

describe("planAddedPages", () => {
  it("finds each new page by its page id, and keeps the pages of the target out", () => {
    const plan = planAddedPages(input({ renames: { Limit: "LimitNew" } }));
    expect(plan.newPages).toEqual(NEW_KEYS);
    expect(plan.onTarget).toEqual([PAGE_KEY("PageA"), PAGE_KEY("PageB")]);
    expect(plan.pending).toEqual([]);
    expect(plan.targetBlock).toBeUndefined();
  });

  it("blocks every new page when the saved set differs from the published set, and names the difference", () => {
    const published = { ...structuredClone(PUBLISHED_SET), questionPages: [TARGET_PAGE_A] };
    const plan = planAddedPages(input({ published }));
    expect(plan.targetBlock).toBe(ADD_PAGES_TEXT.unpublished(TARGET_SCHEME_ID, ["page PageB"]));
    expect(plan.targetBlock).toContain("must publish or discard them");
    for (const key of NEW_KEYS) expect(plan.blocks.get(key)?.map(({ reason }) => reason)).toContain(plan.targetBlock);
  });

  it("blocks when the target has no published set", () => {
    expect(planAddedPages(input({ published: null })).targetBlock).toBe(ADD_PAGES_TEXT.noPublished(TARGET_SCHEME_ID));
  });

  it("blocks when the saved set has no risk groups, because a save would remove them", () => {
    const saved = { ...structuredClone(SAVED_SET), riskGroups: [] };
    const published = { ...structuredClone(PUBLISHED_SET), riskGroups: [] };
    expect(planAddedPages(input({ saved, published })).targetBlock).toBe(ADD_PAGES_TEXT.riskGroupsUnread(TARGET_SCHEME_ID));
    // The published set has risk groups and the saved read has none.
    expect(planAddedPages(input({ saved })).targetBlock).toBe(ADD_PAGES_TEXT.riskGroupsUnread(TARGET_SCHEME_ID));
  });

  it("gives a rename field for a question whose name the target set has, and blocks its page until it has a valid name", () => {
    const plan = planAddedPages(input());
    expect(plan.clashes).toEqual([{ page: PAGE_KEY("PageNew2"), pageLabel: "PageNew2", name: "Limit" }]);
    expect(plan.blocks.get(PAGE_KEY("PageNew2"))?.map(({ reason }) => reason)).toContain(ADD_PAGES_TEXT.clash("Limit", TARGET_SCHEME_ID));
    expect(plan.blocks.get(PAGE_KEY("PageNew1"))).toBeUndefined();

    const renamed = planAddedPages(input({ renames: { Limit: "LimitNew" } }));
    expect(renamed.clashes).toEqual([{ page: PAGE_KEY("PageNew2"), pageLabel: "PageNew2", name: "Limit", newName: "LimitNew" }]);
    expect(renamed.blocks.get(PAGE_KEY("PageNew2"))).toBeUndefined();
    expect(renamed.renames).toEqual({ Limit: "LimitNew" });
    expect(renamed.renameTargets).toEqual({ Limit: "LimitNew" });
    expect(renamed.addedNames).toEqual(expect.arrayContaining(["Start", "Flood", "LimitNew", "Excess"]));
    expect(renamed.addedNames).not.toContain("Limit");
    expect(renamed.bundleNames).toEqual(expect.arrayContaining(["Start", "Flood", "Limit", "Excess"]));
  });

  it("refuses a new name that is empty, has a space, is reserved, is in the target set, or is in another new page", () => {
    const why = (newName: string) => planAddedPages(input({ renames: { Limit: newName } })).clashes[0].problem;
    expect(why("")).toBe(ADD_PAGES_TEXT.badName("Limit", "", ADD_PAGES_TEXT.why.empty));
    expect(why("Limit 2")).toBe(ADD_PAGES_TEXT.badName("Limit", "Limit 2", ADD_PAGES_TEXT.why.space));
    expect(why("ClientName")).toBe(ADD_PAGES_TEXT.badName("Limit", "ClientName", ADD_PAGES_TEXT.why.reserved));
    expect(why("Roof")).toBe(ADD_PAGES_TEXT.badName("Limit", "Roof", ADD_PAGES_TEXT.why.inTarget(TARGET_SCHEME_ID)));
    expect(why("Excess")).toBe(ADD_PAGES_TEXT.badName("Limit", "Excess", ADD_PAGES_TEXT.why.inNew));
    expect(planAddedPages(input({ renames: { Limit: "Roof" } })).renames).toEqual({});
  });

  it("renames the column names of a table question too", () => {
    const table = page("PageT", [question("Limit", { controlType: "TableControl", columns: [{ formName: "Code", controlType: "Text" }] })]);
    const pages = [{ key: PAGE_KEY("PageT"), record: pageRecord(table) }];
    const plan = planAddedPages(input({ pages, renames: { Limit: "LimitT" } }));
    expect(plan.renameTargets).toEqual({ Limit: "LimitT", Limit_Code: "LimitT_Code" });
  });

  it("blocks a page that names a risk group that the target set does not have", () => {
    const pages = [{ key: PAGE_KEY("PageR"), record: pageRecord(page("PageR", [question("Hail", { riskGroup: "Contents" })])) }];
    const plan = planAddedPages(input({ pages }));
    expect(plan.blocks.get(PAGE_KEY("PageR"))?.map(({ reason }) => reason)).toEqual([ADD_PAGES_TEXT.riskGroup("Contents", TARGET_SCHEME_ID)]);
  });

  it("blocks a page whose question trigger or page trigger names a question that the result set does not have", () => {
    const body = page("PageQ", [question("Hail")], { questionTriggers: [{ targetQuestion: "Gone", action: "Show", rules: [{ testQuestionName: "Town" }] }] });
    const pages = [{ key: PAGE_KEY("PageQ"), record: pageRecord(body) }];
    const settings: BundleRecord = { ...SETTINGS_RECORD, sourceIds: [], body: { pageTriggers: [{ pageName: "PageQ", action: "Show", rules: [{ testQuestionName: "Missing" }] }] } };
    const plan = planAddedPages(input({ pages, settings }));
    expect(plan.blocks.get(PAGE_KEY("PageQ"))?.map(({ reason }) => reason)).toEqual([ADD_PAGES_TEXT.names(["Gone", "Missing"])]);
  });

  it("leaves out a page that the person left out, with no block and no rename", () => {
    const plan = planAddedPages(input({ leftOut: new Set([PAGE_KEY("PageNew2")]) }));
    expect(plan.clashes).toEqual([]);
    expect(plan.blocks.size).toBe(0);
    expect(plan.addedNames).not.toContain("Excess");
  });

  // Review O2: a page that an earlier run saved is in the saved set, so Core checks its names too.
  it("finds a clash with a question of a page that an earlier run saved and did not publish", () => {
    const saved = { ...structuredClone(SAVED_SET), questionPages: [TARGET_PAGE_A, BUNDLE_PAGE_NEW1, TARGET_PAGE_B] };
    const extra = { key: PAGE_KEY("PageX"), record: pageRecord(page("PageX", [question("Flood")])) };
    const plan = planAddedPages(input({ saved, pages: [...PAGES, extra], added: new Set([PAGE_KEY("PageNew1")]), renames: { Limit: "LimitNew" } }));
    expect(plan.pending).toEqual([PAGE_KEY("PageNew1")]);
    expect(plan.clashes).toContainEqual({ page: PAGE_KEY("PageX"), pageLabel: "PageX", name: "Flood" });
  });

  // Review O3: Core refuses a reserved "<question>_<column>" name of a multi-row question (QuestionSetsService.cs:415-420).
  it("refuses a new name that makes a reserved column name of a table question", () => {
    const table = page("PageT", [question("Limit", { controlType: "TableControl", columns: [{ formName: "Amount", controlType: "Text" }] })]);
    const plan = planAddedPages(input({ pages: [{ key: PAGE_KEY("PageT"), record: pageRecord(table) }], renames: { Limit: "DD" } }));
    expect(plan.clashes[0].problem).toBe(ADD_PAGES_TEXT.badName("Limit", "DD", ADD_PAGES_TEXT.why.reserved));
    expect(plan.renames).toEqual({});
  });

  // Review O1: the map names a page as added, and the saved set does not have it. Someone discarded the saved edits.
  it("adds again a page that the import map names as added when the saved set does not have it", () => {
    const plan = planAddedPages(input({ added: new Set([PAGE_KEY("PageNew1")]), publishedByMap: new Set([PAGE_KEY("PageNew1")]), renames: { Limit: "LimitNew" } }));
    expect(plan.newPages).toContain(PAGE_KEY("PageNew1"));
    expect(plan.stale).toEqual([PAGE_KEY("PageNew1")]);
    expect(planAddedPages(input()).stale).toEqual([]);
  });

  it("treats a page that an earlier run saved and did not publish as pending, and does not count it as an unpublished edit", () => {
    const saved = { ...structuredClone(SAVED_SET), questionPages: [TARGET_PAGE_A, BUNDLE_PAGE_NEW1, TARGET_PAGE_B] };
    const plan = planAddedPages(input({ saved, added: new Set([PAGE_KEY("PageNew1")]) }));
    expect(plan.pending).toEqual([PAGE_KEY("PageNew1")]);
    expect(plan.newPages).toEqual([PAGE_KEY("PageFirst"), PAGE_KEY("PageNew2")]);
    expect(plan.targetBlock).toBeUndefined();
    // Once the map records its publish, the page is a page of the target.
    const done = planAddedPages(input({ saved, published: saved, added: new Set([PAGE_KEY("PageNew1")]), publishedByMap: new Set([PAGE_KEY("PageNew1")]) }));
    expect(done.pending).toEqual([]);
    expect(done.onTarget).toContain(PAGE_KEY("PageNew1"));
  });
});

describe("unpublishedParts and sameSaveFields", () => {
  it("compares the save fields only, and names each part that differs", () => {
    expect(sameSaveFields(SAVED_SET, PUBLISHED_SET)).toBe(true);
    expect(unpublishedParts(SAVED_SET, PUBLISHED_SET, new Set())).toEqual([]);
    const changed = structuredClone(SAVED_SET);
    (changed.pageTriggers as Json[]).push({ pageName: "PageA", action: "Hide", rules: [] });
    ((changed.riskGroups as Json[])[1] as Json).colour = "red";
    expect(unpublishedParts(changed, PUBLISHED_SET, new Set())).toEqual(["the page triggers", "the risk groups"]);
  });
});

describe("addPagesSaveBody", () => {
  const renames = { Limit: "LimitNew" };
  const kept = PAGE_RECORDS.filter((record) => ["PageFirst", "PageNew1", "PageNew2"].includes(String(record.unit.sourceId)));
  const order = PAGE_RECORDS.map((record) => String(record.unit.sourceId));

  it("adds each new page after the nearest earlier page of the bundle that the target has, or before the first page", () => {
    const built = addPagesSaveBody({ basis: SAVED_SET, order, pages: kept, settings: SETTINGS_RECORD, resolve, renames });
    if (!built.ok) throw new Error("blocked");
    expect(pageIds(built.body)).toEqual(["PageFirst", "PageA", "PageNew1", "PageB", "PageNew2"]);
    // Each page of the target is in the body with no change.
    expect(built.body.questionPages[1]).toEqual(TARGET_PAGE_A);
    expect(built.body.questionPages[3]).toEqual(TARGET_PAGE_B);
    expect(built.body.riskGroups).toEqual(SAVED_SET.riskGroups);
  });

  it("holds the page triggers of the target and each page trigger of a new page, remapped and renamed", () => {
    const built = addPagesSaveBody({ basis: SAVED_SET, order, pages: kept, settings: SETTINGS_RECORD, resolve, renames });
    if (!built.ok) throw new Error("blocked");
    expect(built.body.pageTriggers).toEqual([TARGET_TRIGGER, { pageName: "PageNew2", action: "Show", rules: [expect.objectContaining({ testQuestionName: "LimitNew", testValue: `DATALOOKUP_ID_${3 + OFFSET}` })] }]);
  });

  it("remaps the ids of a new page and renames the question and each reference to it", () => {
    const built = addPagesSaveBody({ basis: SAVED_SET, order, pages: kept, settings: SETTINGS_RECORD, resolve, renames });
    if (!built.ok) throw new Error("blocked");
    const flood = built.body.questionPages[2] as Json;
    expect(((flood.questions as Json[])[0] as Json).fileLookup).toBe(String(3 + OFFSET));
    const second = built.body.questionPages[4] as Json;
    expect((second.questions as Json[]).map((item) => item.formName)).toEqual(["LimitNew", "Excess"]);
    expect(((second.validators as Json[])[0].rules as Json[])[0].testQuestionName).toBe("LimitNew");
    // The page of the target with Limit keeps its name.
    expect(((built.body.questionPages[3] as Json).questions as Json[])[0].formName).toBe("Limit");
    // Each new part with its record, for the write check.
    expect(built.parts.map(({ record }) => record.unit.kind)).toEqual(["page", "page", "page", "question-set"]);
  });

  it("blocks a new page with an id that has no target", () => {
    const built = addPagesSaveBody({ basis: SAVED_SET, order, pages: kept, settings: SETTINGS_RECORD, resolve: () => undefined, renames });
    expect(built.ok).toBe(false);
  });
});

describe("checkAddedPages", () => {
  const order = PAGE_RECORDS.map((record) => String(record.unit.sourceId));
  const kept = PAGE_RECORDS.filter((record) => ["PageNew1"].includes(String(record.unit.sourceId)));
  const built = addPagesSaveBody({ basis: SAVED_SET, order, pages: kept, settings: SETTINGS_RECORD, resolve, renames: {} });
  if (!built.ok) throw new Error("blocked");
  const sent = built.body;

  it("passes when each page of the target is the same and each new page is present", () => {
    const read = { ...SAVED_SET, questionPages: structuredClone(sent.questionPages), pageTriggers: sent.pageTriggers };
    const checked = checkAddedPages(SAVED_SET, sent, read);
    expect(checked.missing).toEqual([]);
    expect(checked.rows.every(({ matches }) => matches)).toBe(true);
  });

  it("names a page of the target that changed, and a new page that is missing", () => {
    const changedA = { ...TARGET_PAGE_A, pageTitle: "Other" };
    const read = { ...SAVED_SET, questionPages: [changedA, TARGET_PAGE_B] };
    const checked = checkAddedPages(SAVED_SET, sent, read);
    expect(checked.missing).toEqual(["page PageA changed", "page PageNew1 is not present"]);
  });

  it("names a risk group that the read does not have", () => {
    const read = { ...SAVED_SET, questionPages: sent.questionPages, riskGroups: [(SAVED_SET.riskGroups as Json[])[0]] };
    expect(checkAddedPages(SAVED_SET, sent, read).missing).toEqual(["risk group Buildings is not present"]);
  });
});

describe("the import map of added pages", () => {
  it("keys an added page and its publish by the page id", () => {
    expect(addedPageKey("PageNew1")).toBe(JSON.stringify(["page", "string", "PageNew1"]));
    expect(publishedPageKey("PageNew1")).toBe(`publish:${addedPageKey("PageNew1")}`);
  });

  it("saves the new names for the target scheme, and a new session reads them back", () => {
    const map = withSavedPageRenames(emptyImportMap("b-pages-1", "dev"), TARGET_SCHEME_ID, { Limit: "LimitNew" });
    expect(savedPageRenames(map, TARGET_SCHEME_ID)).toEqual({ Limit: "LimitNew" });
    expect(savedPageRenames(map, TARGET_SCHEME_ID + 1)).toEqual({});
    const read = parseImportMap(JSON.stringify(map));
    expect(read && savedPageRenames(read, TARGET_SCHEME_ID)).toEqual({ Limit: "LimitNew" });
    // The same names again give the same map. A changed name replaces the saved one.
    expect(withSavedPageRenames(map, TARGET_SCHEME_ID, { Limit: "LimitNew" })).toBe(map);
    expect(savedPageRenames(withSavedPageRenames(map, TARGET_SCHEME_ID, { Limit: "LimitB" }), TARGET_SCHEME_ID)).toEqual({ Limit: "LimitB" });
  });
});
