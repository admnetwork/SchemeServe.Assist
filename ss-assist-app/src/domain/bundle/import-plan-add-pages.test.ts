import { describe, expect, it } from "vitest";
import { ADD_MANIFEST, ADD_RECORDS, addPlan, PAGE_KEY, PUBLISHED_SET, RULE_60_KEY, SAVED_SET, TARGET_PAGE_A, TARGET_WITH_SETS } from "../../../test/add-pages";
import { ratingRecord } from "./ratings";
import type { Manifest } from "./types";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { ADD_PAGES_TEXT, addedPageKey, withSavedPageRenames } from "./add-pages";
import { addEntry, emptyImportMap } from "./import-map";
import { PLAN_TEXT, planUnitKey, type ImportPlan } from "./import-plan";
import { TEMPLATE_TEXT } from "./template-text";
import { templateRecord } from "./templates";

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

// The fixture with lookup 3 broken on the source: the page that names it is left out (review R1).
const BROKEN_MANIFEST: Manifest = {
  ...ADD_MANIFEST,
  references: ADD_MANIFEST.references.map((item) => (item.kind === "lookup" ? { ...item, reason: "The lookup is not found.", code: "lookup:forbidden" as const } : item)),
};

// A main rating of insurer 7 whose table tests Limit and sets Excess (review: a rating that names a renamed question).
function withRating(): { manifest: Manifest; records: typeof ADD_RECORDS } {
  const raw = {
    ratingId: 6201,
    isMainRiskGroup: true,
    schemeId: 501,
    insurerId: 7,
    riskGroupId: 0,
    recordType: "First Premium",
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Limit", value: "A", columnIndex: 0 }], actions: [{ name: "SetValue", parameter: "Excess", value: "2", columnIndex: 1 }] }] }],
  };
  const rating = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!rating.ok) throw new Error("expected a rating record");
  return {
    manifest: {
      ...ADD_MANIFEST,
      cut: { ...ADD_MANIFEST.cut, kinds: [...ADD_MANIFEST.cut.kinds, "ratings"] },
      units: [...ADD_MANIFEST.units, { ...rating.record.unit, batch: "ratings-1.json" }],
      batches: [...ADD_MANIFEST.batches, { file: "ratings-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "c".repeat(64), dependsOn: [] }],
      ratings: [rating.entry],
    },
    records: [...ADD_RECORDS, rating.record],
  };
}

const findings = (plan: ImportPlan, id: string) => plan.checks.find((check) => check.id === id)?.findings ?? [];

// A template prints an empty text for a name that the question set does not have, and SchemeServe gives no error.
describe("buildImportPlan: a template that prints a renamed question", () => {
  const html = "[Limit_Value]";
  const template = templateRecord({ documentTemplateId: 31, record: { schemeId: 501, insurerId: 7, name: "Synth SOF", type: "QSD" }, file: { fileExtension: "qsd", bytes: new TextEncoder().encode(html) } });
  const given = {
    manifest: { ...ADD_MANIFEST, units: [...ADD_MANIFEST.units, { ...template.unit, batch: "templates-1.json" }], batches: [...ADD_MANIFEST.batches, { file: "templates-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "d".repeat(64), dependsOn: [] }] } satisfies Manifest,
    records: [...ADD_RECORDS, template],
  };

  it("names the question on the step of the templates", () => {
    expect(step(addPlan({ ...given, edits: RENAMED }), "templates")?.notes).toContain(TEMPLATE_TEXT.renamed("Synth SOF", ["Limit"]));
    const same = step(addPlan(given), "templates");
    expect(same).toMatchObject({ count: 1 });
    expect(same?.notes).toBeUndefined();
  });

  it("has a warning in the checks, which the person sees with the step closed", () => {
    expect(findings(addPlan({ ...given, edits: RENAMED }), "import:renamed-in-template").map(({ message }) => message)).toEqual([TEMPLATE_TEXT.renamed("Synth SOF", ["Limit"])]);
    expect(findings(addPlan(given), "import:renamed-in-template")).toEqual([]);
    expect(findings(addPlan({ ...given, edits: { ...RENAMED, leftOutUnits: [planUnitKey(template.unit)] } }), "import:renamed-in-template")).toEqual([]);
  });

  // A rule finds its document by the name, so it can make the old one.
  it("warns of a template with the same name in the target scheme", () => {
    const sameName = (templates: typeof TARGET_WITH_SETS.templates, record = template) => findings(addPlan({ ...given, records: [...ADD_RECORDS, record], scheme: { ...TARGET_WITH_SETS, templates } }), "import:same-template").map(({ message }) => message);
    expect(sameName([{ id: 88, name: "synth sof ", insurerId: 0 }])).toEqual([TEMPLATE_TEXT.sameName("Synth SOF", TARGET_SCHEME_ID)]);
    expect(sameName([{ id: 88, name: "Synth SOF", insurerId: 1007 }])).toHaveLength(1);
    expect(sameName([{ id: 88, name: "Synth SOF", insurerId: 1009 }])).toEqual([]);
    expect(sameName([{ id: 88, name: "Synth SOF", insurerId: 1009 }], templateRecord({ documentTemplateId: 31, record: { schemeId: 501, insurerId: 0, name: "Synth SOF", type: "QSD" }, file: { fileExtension: "qsd", bytes: new TextEncoder().encode(html) } }))).toHaveLength(1);
    expect(sameName([{ id: 88, name: "Synth SOF 2", insurerId: 0 }])).toEqual([]);
  });
});

describe("buildImportPlan: added pages that do not run (review R1, O1, O5)", () => {
  it("does not count a new page that is left out for a broken lookup as added", () => {
    const plan = addPlan({ manifest: BROKEN_MANIFEST, edits: { ...RENAMED, publish: true } });
    expect(plan.leftOut.find(({ key }) => key === PAGE_KEY("PageNew1"))).toMatchObject({ by: "broken" });
    // A page trigger of PageNew2 names lookup 3 too.
    expect(plan.leftOut.find(({ key }) => key === PAGE_KEY("PageNew2"))).toMatchObject({ by: "broken" });
    expect(plan.addedPages?.pages.map(({ key }) => key)).toEqual([PAGE_KEY("PageFirst")]);
    expect(plan.addedPages?.clashes).toEqual([]);
    // Rule 60 tests Flood, which is on a left-out page: the rule gets the warning and a question-name choice.
    expect(findings(plan, "import:left-out-questions").some(({ target, message }) => target === RULE_60_KEY && message.includes("question Flood"))).toBe(true);
    expect(plan.questions?.rows.map(({ name }) => name)).toEqual(["Flood"]);
  });

  it("does not make the rules wait for the add step or Publish when the person leaves out the add step", () => {
    const plan = addPlan({ edits: { ...RENAMED, publish: true, leftOutSteps: ["add-pages"] } });
    const add = plan.steps.find(({ key }) => key === "add-pages");
    const publish = plan.steps.find(({ kind }) => kind === "publish");
    expect(add?.included).toBe(false);
    expect(publish?.included).toBe(false);
    expect(plan.addedPages?.pages).toEqual([]);
    expect(plan.addedPages?.clashes).toEqual([]);
    expect(plan.questions?.map).not.toHaveProperty("Limit", "LimitNew");
    const rules = plan.steps.find(({ kind }) => kind === "rules");
    expect(rules?.dependsOn).not.toContain(add?.n);
    expect(rules?.dependsOn).not.toContain(publish?.n);
  });

  it("warns on a kept rule that tests a name of a left-out page when the target has another question of that name", () => {
    const plan = addPlan({ edits: { publish: true, leftOutUnits: [PAGE_KEY("PageNew2")] } });
    expect(findings(plan, "import:left-out-questions")).toContainEqual({ target: RULE_60_KEY, message: ADD_PAGES_TEXT.otherQuestion("Rule 60", "Limit", "PageNew2", TARGET_SCHEME_ID) });
  });

  it("adds again a page that the import map names as added and the saved set does not have, and says so", () => {
    let map = emptyImportMap(ADD_MANIFEST.bundleId, "dev");
    map = addEntry(map, { key: addedPageKey("PageNew1"), idKind: "page", sourceId: "PageNew1", name: "PageNew1", targetId: TARGET_SCHEME_ID, how: "created" });
    const plan = addPlan({ map, edits: { ...RENAMED, publish: true } });
    expect(plan.addedPages?.pages.map(({ key }) => key)).toContain(PAGE_KEY("PageNew1"));
    expect(plan.addedPages?.stale).toEqual(["PageNew1"]);
    expect(plan.steps.find(({ key }) => key === "add-pages")?.notes).toContain(ADD_PAGES_TEXT.stale("PageNew1", TARGET_SCHEME_ID));
  });

  it("gives a rating that names a renamed question the new name", () => {
    const { manifest, records } = withRating();
    const plan = addPlan({ manifest, records, edits: { ...RENAMED, publish: true } });
    const rating = plan.ratings?.find(({ key }) => key === planUnitKey({ kind: "rating", sourceId: 6201 }));
    expect(rating?.mapping.state).toBe("mapped");
    const body = rating?.mapping.state === "mapped" ? (rating.mapping.body as { tables: { rows: { conditions: { parameter: string }[]; actions: { parameter: string }[] }[] }[] }) : undefined;
    expect(body?.tables[0].rows[0].conditions[0].parameter).toBe("LimitNew");
    expect(body?.tables[0].rows[0].actions[0].parameter).toBe("Excess");
    expect(rating?.mapping).not.toHaveProperty("strip");
  });
});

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
