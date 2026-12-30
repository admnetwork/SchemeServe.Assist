import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { addEntry, emptyImportMap } from "./import-map";
import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits } from "./import-plan";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice, type ReviewedMapping } from "./mapping";
import { remapRecord } from "./remap";
import { REFERENCE_REASON } from "./scheme";
import type { TargetScheme } from "./target-scheme";
import { mappedTemplateIds, pickConflicts, pickEntries, pickResolver, staleTemplateKeys, TEMPLATE_PICK_TEXT, templatePickItems, withTemplatePicks, type TemplatePickMode } from "./template-pick";
import type { BundleRecord, Manifest } from "./types";

// Slice 10 Task 11: a template id that the bundle does not hold, on a document control or in a field with other text,
// gets a choice in the mapping review. For a new scheme the choice lists the held templates of the bundle. In existing
// mode it lists the templates of the target scheme. Every target id differs from its source id, so that a leaked source
// id fails a test. Every value is synthetic.

const UNHELD = 777;
const TOKEN = `DOCUMENTTEMPLATE_ID_${UNHELD}`;
const KEY_777 = mappingKey("template", UNHELD);
const KEY_31 = mappingKey("template", 31);

// Page p-5: a Download Documents question with the id in its template field, and a text question that holds the token
// with other text.
const PAGE_5: BundleRecord = {
  unit: { kind: "page", sourceId: "p-5" },
  sourceIds: [
    { path: "questions.0.downloadDocumentTemplateId", idKind: "template", sourceId: UNHELD, match: String(UNHELD), at: 0 },
    { path: "questions.1.text", idKind: "template", sourceId: UNHELD, match: TOKEN, at: 4 },
  ],
  body: {
    name: "Wording",
    questions: [
      { name: "Docs", controlType: "DownloadDocument", downloadDocumentTemplateId: String(UNHELD) },
      { name: "Note", controlType: "Text", text: `See ${TOKEN} first` },
    ],
  },
};

// Rule 47 under insurer 7, with the token in an action parameter.
const RULE_47: BundleRecord = {
  unit: { kind: "rule", sourceId: 47 },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: 47 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "actions.0.parameters.0.value", idKind: "template", sourceId: UNHELD, match: TOKEN, at: 0 },
  ],
  body: { insurerId: 7, conditions: [], actions: [{ actionTypeId: 30, parameters: [{ name: "Template", value: TOKEN }] }] },
};

const RECORDS_T: BundleRecord[] = [...RECORDS, PAGE_5, RULE_47];
const MANIFEST_T: Manifest = {
  ...MANIFEST,
  units: [...MANIFEST.units, { kind: "page", sourceId: "p-5", batch: "question-set-1.json" }, { kind: "rule", sourceId: 47, batch: "rules-2.json" }],
  references: [...MANIFEST.references, { kind: "template", sourceId: UNHELD, name: "", held: false, reason: REFERENCE_REASON.noTemplateId, code: "template:no-template-id" }],
};

const SCHEME_TEMPLATES: TargetScheme = {
  ...TARGET_SCHEME,
  templates: [
    { id: 777 + OFFSET, name: "Synth wording", insurerId: 7 + OFFSET },
    { id: 888 + OFFSET, name: null, insurerId: 0 },
  ],
};
const NEW: TemplatePickMode = { kind: "new" };
const EXISTING: TemplatePickMode = { kind: "existing", templates: SCHEME_TEMPLATES.templates, insurers: TARGET.insurers };

const P5 = planUnitKey({ kind: "page", sourceId: "p-5" });
const R47 = planUnitKey({ kind: "rule", sourceId: 47 });

function reviewed(choices: [string, MappingChoice][], mode: TemplatePickMode | undefined) {
  const review = reviewMappings(buildMappings(MANIFEST_T, RECORDS_T, TARGET), new Map([...RESOLVING, ...choices]), TARGET);
  return withTemplatePicks(review, mode);
}

function mappingOf(review: { mappings: ReviewedMapping[] }, key: string): ReviewedMapping | undefined {
  return review.mappings.find((mapping) => mapping.key === key);
}

function newPlan(choices: [string, MappingChoice][], edits: Partial<ImportEdits> = {}) {
  const review = reviewed(choices, NEW);
  return buildImportPlan({ manifest: MANIFEST_T, records: RECORDS_T, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, ...edits } });
}

function existingPlan(choices: [string, MappingChoice][]) {
  const review = reviewed(choices, EXISTING);
  return buildImportPlan({
    manifest: MANIFEST_T,
    records: RECORDS_T,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: NO_EDITS,
    targetScheme: SCHEME_TEMPLATES,
  });
}

const openKeys = (plan: ReturnType<typeof newPlan>, unit: string) => plan.blocked.find(({ key }) => key === unit)?.open.map(({ key }) => key) ?? [];

describe("templatePickItems", () => {
  it("lists only the held templates of the bundle for a new scheme", () => {
    const items = templatePickItems(reviewed([], NEW).mappings, NEW);
    expect(items.map(({ choice }) => choice)).toEqual([{ kind: "held", key: KEY_31 }]);
    expect(items[0].label).toContain("Schedule");
  });

  it("lists only the templates of the target scheme in existing mode", () => {
    const items = templatePickItems(reviewed([], EXISTING).mappings, EXISTING);
    expect(items.map(({ choice }) => choice)).toEqual([
      { kind: "use", target: { id: 777 + OFFSET, name: "Synth wording" } },
      { kind: "use", target: { id: 888 + OFFSET, name: `Template ${888 + OFFSET}` } },
    ]);
  });

  it("names the insurer of each template of the target scheme, because the list holds every insurer", () => {
    const labels = templatePickItems(reviewed([], EXISTING).mappings, EXISTING).map(({ label }) => label);
    expect(labels).toEqual([`Synth wording (${777 + OFFSET}), insurer Synth Insurer (${7 + OFFSET})`, `Template ${888 + OFFSET} (${888 + OFFSET}), any insurer`]);
    // An insurer that the target list does not name shows its id.
    const other = templatePickItems([], { kind: "existing", templates: [{ id: 999 + OFFSET, name: "Other", insurerId: 60 + OFFSET }] });
    expect(other[0].label).toBe(`Other (${999 + OFFSET}), insurer ${60 + OFFSET}`);
  });

  it("lists nothing in existing mode before Assist reads the target scheme", () => {
    expect(templatePickItems(reviewed([], undefined).mappings, undefined)).toEqual([]);
  });
});

describe("withTemplatePicks", () => {
  it("leaves the id not resolved with no choice, and the plan blocks each unit that needs it, as in slice 7", () => {
    expect(mappingOf(reviewed([], NEW), KEY_777)?.state).toBe("unresolved");
    const plan = newPlan([]);
    expect(openKeys(plan, P5)).toContain(KEY_777);
    expect(openKeys(plan, R47)).toContain(KEY_777);
    expect(plan.ready).toBe(false);
  });

  it("uses a held template of the bundle for a new scheme: the template step creates it, and the units need it", () => {
    const review = reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], NEW);
    const mapping = mappingOf(review, KEY_777);
    expect(mapping).toMatchObject({ state: "create", chosen: true, create: { kind: "held-template", key: KEY_31, sourceId: 31, name: "Schedule" } });
    expect(mapping?.target).toBeUndefined();
    expect(review.counts.unresolved).toBe(reviewed([], NEW).counts.unresolved - 1);
    const plan = newPlan([[KEY_777, { kind: "held", key: KEY_31 }]]);
    expect(plan.blocked.map(({ key }) => key)).not.toContain(P5);
    expect(plan.blocked.map(({ key }) => key)).not.toContain(R47);
  });

  it("leaves out the units that need the picked template when the person leaves the template out", () => {
    const template31 = planUnitKey({ kind: "template", sourceId: 31 });
    const plan = newPlan([[KEY_777, { kind: "held", key: KEY_31 }]], { leftOutUnits: [template31] });
    const left = new Map(plan.leftOut.map((unit) => [unit.key, unit]));
    expect(left.get(P5)?.by).toBe("dependency");
    expect(left.get(R47)?.by).toBe("dependency");
  });

  it("maps the id to a template of the target scheme in existing mode, and the rule is no longer blocked by it", () => {
    const target = { id: 777 + OFFSET, name: "Synth wording" };
    const review = reviewed([[KEY_777, { kind: "use", target }]], EXISTING);
    expect(mappingOf(review, KEY_777)).toMatchObject({ state: "matched", target, chosen: true });
    expect(openKeys(existingPlan([[KEY_777, { kind: "use", target }]]), R47)).not.toContain(KEY_777);
    expect(openKeys(existingPlan([]), R47)).toContain(KEY_777);
  });

  it("refuses a choice that is not in the list of the mode", () => {
    // A target template for a new scheme, a held template in existing mode, and a template that is not on the scheme.
    expect(mappingOf(reviewed([[KEY_777, { kind: "use", target: { id: 777 + OFFSET, name: "x" } }]], NEW), KEY_777)?.state).toBe("unresolved");
    expect(mappingOf(reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], EXISTING), KEY_777)?.state).toBe("unresolved");
    expect(mappingOf(reviewed([[KEY_777, { kind: "use", target: { id: 999 + OFFSET, name: "x" } }]], EXISTING), KEY_777)?.state).toBe("unresolved");
    // A held template is not a choice for itself, or for an id that is not a template.
    expect(mappingOf(reviewed([[KEY_777, { kind: "held", key: mappingKey("lookup", 3) }]], NEW), KEY_777)?.state).toBe("unresolved");
    expect(mappingOf(reviewed([[KEY_777, { kind: "use", target: { id: 777 + OFFSET, name: "x" } }]], undefined), KEY_777)?.state).toBe("unresolved");
  });

  it("does not change a held template or any other mapping", () => {
    const before = reviewed([], undefined);
    const after = withTemplatePicks(before, NEW);
    expect(after.mappings.filter(({ key }) => key !== KEY_777)).toEqual(before.mappings.filter(({ key }) => key !== KEY_777));
  });
});

describe("the reason of a template id that the bundle does not hold", () => {
  it("names the pick as a choice", () => {
    expect(mappingOf(reviewed([], NEW), KEY_777)?.reason).toMatch(/or pick a template to use in its place/);
    const plain = buildMappings({ ...MANIFEST_T, references: MANIFEST_T.references.filter(({ kind, sourceId }) => !(kind === "template" && sourceId === UNHELD)) }, RECORDS_T, TARGET);
    expect(plain.find(({ key }) => key === KEY_777)?.reason).toMatch(/or pick a template to use in its place/);
  });
});

describe("pickEntries", () => {
  const empty = emptyImportMap(MANIFEST_T.bundleId, "dev");
  const held31 = { key: KEY_31, idKind: "template" as const, sourceId: 31, name: "Schedule", targetId: 5031, how: "created" as const };
  const picked = reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], NEW).mappings;

  it("gives a matched entry for the picked id once the map has the held template", () => {
    expect(pickEntries(empty, picked)).toEqual({ entries: [] });
    expect(pickEntries(addEntry(empty, held31), picked)).toEqual({
      entries: [{ key: KEY_777, idKind: "template", sourceId: UNHELD, name: "", targetId: 5031, how: "matched" }],
    });
  });

  it("gives nothing again when the map has the same target, and names a pick with another target", () => {
    const same = addEntry(addEntry(empty, held31), { key: KEY_777, idKind: "template", sourceId: UNHELD, name: "", targetId: 5031, how: "matched" });
    expect(pickEntries(same, picked)).toEqual({ entries: [] });
    const other = addEntry(empty, { key: KEY_777, idKind: "template", sourceId: UNHELD, name: "", targetId: 5032, how: "matched" });
    expect(pickEntries(other, picked).changed?.key).toBe(KEY_777);
    expect(pickEntries(addEntry(other, held31), picked).changed?.key).toBe(KEY_777);
  });
});

describe("an import map that already holds the picked id", () => {
  const empty = emptyImportMap(MANIFEST_T.bundleId, "dev");
  const held31 = { key: KEY_31, idKind: "template" as const, sourceId: 31, name: "Schedule", targetId: 5031, how: "created" as const };
  const held32 = { key: mappingKey("template", 32), idKind: "template" as const, sourceId: 32, name: "Wording", targetId: 5032, how: "created" as const };
  const pick777 = (targetId: number) => ({ key: KEY_777, idKind: "template" as const, sourceId: UNHELD, name: "", targetId, how: "matched" as const });
  const picked = reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], NEW).mappings;

  it("finds a pick that the map records with another target, and names the template of the map", () => {
    const other = addEntry(addEntry(addEntry(empty, held31), held32), pick777(5032));
    const [issue] = pickConflicts(other, picked);
    expect(issue).toMatchObject({ id: "import:template-pick", blocking: true });
    expect(issue.reason).toBe(TEMPLATE_PICK_TEXT.conflict(String(UNHELD), "Wording", 5032));
    expect(pickConflicts(addEntry(addEntry(empty, held31), pick777(5031)), picked)).toEqual([]);
    expect(pickConflicts(empty, picked)).toEqual([]);
    expect(pickConflicts(undefined, picked)).toEqual([]);
  });

  it("blocks the plan of a later batch with such a pick, before Confirm", () => {
    const map = addEntry(addEntry(addEntry(empty, held31), held32), pick777(5032));
    const review = reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], NEW);
    const plan = buildImportPlan({ manifest: MANIFEST_T, records: RECORDS_T, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: NO_EDITS, map });
    expect(plan.issues.find(({ id }) => id === "import:template-pick")?.reason).toBe(TEMPLATE_PICK_TEXT.conflict(String(UNHELD), "Wording", 5032));
    expect(plan.ready).toBe(false);
  });

  it("gives the target id of each unheld template id that the map holds, for the review", () => {
    const map = addEntry(addEntry(empty, held31), pick777(5031));
    expect([...mappedTemplateIds(map, reviewed([], NEW).mappings)]).toEqual([[KEY_777, 5031]]);
    expect(mappedTemplateIds(undefined, reviewed([], NEW).mappings).size).toBe(0);
  });

  it("names each matched template entry with the target id of a template that is created again", () => {
    const map = addEntry(addEntry(addEntry(empty, held31), held32), pick777(5031));
    expect(staleTemplateKeys(map, new Set([KEY_31]))).toEqual([KEY_777]);
    expect(staleTemplateKeys(map, new Set([held32.key]))).toEqual([]);
    expect(staleTemplateKeys(map, new Set([mappingKey("lookup", 3)]))).toEqual([]);
  });
});

describe("pickResolver", () => {
  // The template step created held template 31 as 5031 on the target. No source id is near it.
  const map = addEntry(emptyImportMap(MANIFEST_T.bundleId, "dev"), { key: KEY_31, idKind: "template", sourceId: 31, name: "Schedule", targetId: 5031, how: "created" });
  const review = reviewed([[KEY_777, { kind: "held", key: KEY_31 }]], NEW);

  it("remaps the id in every slot that names it to the target id of the picked held template", () => {
    const resolve = pickResolver(map, review.mappings);
    const page = remapRecord(PAGE_5, resolve);
    if (!page.ok) throw new Error("page blocked");
    expect(page.body).toEqual({
      name: "Wording",
      questions: [
        { name: "Docs", controlType: "DownloadDocument", downloadDocumentTemplateId: "5031" },
        { name: "Note", controlType: "Text", text: "See DOCUMENTTEMPLATE_ID_5031 first" },
      ],
    });
    const rule = remapRecord({ ...RULE_47, sourceIds: RULE_47.sourceIds.filter(({ idKind }) => idKind === "template") }, resolve);
    if (!rule.ok) throw new Error("rule blocked");
    expect(JSON.stringify(rule.body)).toContain("DOCUMENTTEMPLATE_ID_5031");
    for (const body of [page.body, rule.body]) expect(JSON.stringify(body)).not.toMatch(/777|\b31\b/);
  });

  it("blocks the slots with no pick, and before the template step gives the target id", () => {
    const none = remapRecord(PAGE_5, pickResolver(map, reviewed([], NEW).mappings));
    expect(none.ok).toBe(false);
    const early = remapRecord(PAGE_5, pickResolver(emptyImportMap(MANIFEST_T.bundleId, "dev"), review.mappings));
    expect(early.ok === false && early.blocked.map(({ why }) => why)).toEqual(["no-target", "no-target"]);
  });

  it("gives every other id from the import map, as mapResolver does", () => {
    const resolve = pickResolver(map, review.mappings);
    expect(resolve("template", 31)).toBe(5031);
    expect(resolve("lookup", 3)).toBeUndefined();
    expect(resolve("condition-type", 4)).toBe(4);
  });
});
