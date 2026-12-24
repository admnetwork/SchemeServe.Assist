import { describe, expect, it } from "vitest";
import { extraRule, MANIFEST, OFFSET, RECORDS } from "../../../test/import-plan";
import { existingPlan, MANIFEST_47, RULE_47, TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
import { addDoneBatch, addEntry, emptyImportMap } from "./import-map";
import { importProposal, PLAN_TEXT, planUnitKey, type ImportPlan } from "./import-plan";
import { mappingKey } from "./mapping";
import { existingTargetEntry, TARGET_TEXT } from "./target-scheme";

// Slice 10 Task 4: the plan of an import into an existing scheme. It is a mode of the later-batch path of slice 7
// Task 12. Every value here is synthetic. The fixture is in test/import-plan.ts and test/target-scheme.ts.

const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });
const SET_UNITS = [planUnitKey({ kind: "question-set", sourceId: 900 }), ...["p-1", "p-2", "p-3", "p-4"].map((id) => planUnitKey({ kind: "page", sourceId: id }))];
// Insurer 9 (Calder Re) to the scheme insurer 1007, and the reference-only lookup 14 created empty. Rule 45 is under
// insurer 12, which the source scheme does not have, so it stays blocked.
const ON_SCHEME = (key: (idKind: string, sourceId: number | null) => string): [string, { kind: "use"; target: { id: number; name: string } } | { kind: "create" }][] => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];
const READY_EDITS = { leftOutUnits: [rule(45)] };

function issue(plan: ImportPlan, id: string) {
  return plan.issues.find((item) => item.id === id);
}

function openFor(plan: ImportPlan, key: string) {
  return plan.blocked.find((unit) => unit.key === key)?.open ?? [];
}

describe("buildImportPlan: import into an existing scheme", () => {
  it("adds to the target scheme, with no insurer, scheme, question-set, or Publish step", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS });
    expect(plan.later).toEqual({ schemeId: TARGET_SCHEME_ID, schemeName: "Synth Home Dev", insurers: [7 + OFFSET], existing: true });
    const kinds = plan.steps.map(({ kind }) => kind);
    for (const kind of ["insurers", "scheme", "question-set", "publish"]) expect(kinds).not.toContain(kind);
    expect(kinds).toContain("rules");
    expect(plan.ready).toBe(true);
  });

  it("lists each question-set and page unit as left out, with the reason", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS });
    for (const key of SET_UNITS) {
      expect(plan.leftOut.find((unit) => unit.key === key)).toMatchObject({ by: "target", reason: PLAN_TEXT.existingSet });
    }
    expect(PLAN_TEXT.existingSet).toBe("Import into an existing scheme does not change what its question set already has.");
  });

  it("does not leave out a rule because the question-set unit is left out", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS });
    for (const id of [42, 43, 44, 46]) expect(plan.leftOut.map(({ key }) => key)).not.toContain(rule(id));
  });

  it("blocks a rule whose insurer is not on the target scheme, until the person maps it to a scheme insurer", () => {
    const other = existingPlan({ choices: (key) => [[key("insurer", 9), { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }], [key("lookup", 14), { kind: "create" }]], edits: READY_EDITS });
    expect(other.ready).toBe(false);
    const open = openFor(other, rule(43));
    expect(open.map(({ key }) => key)).toContain(mappingKey("insurer", 9));
    expect(open.find(({ key }) => key === mappingKey("insurer", 9))?.reason).toBe(TARGET_TEXT.notSchemeInsurer(TARGET_SCHEME_ID));
    // The insurer is not turned into insurer 0, and the rule is not left out silently.
    expect(other.leftOut.map(({ key }) => key)).not.toContain(rule(43));
    expect(existingPlan({ choices: ON_SCHEME, edits: READY_EDITS }).blocked).toEqual([]);
  });

  it("blocks a rule whose insurer the person chose to create, because Part A adds no insurer to an existing scheme (R12)", () => {
    const create = existingPlan({ choices: (key) => [[key("insurer", 9), { kind: "create" }], [key("lookup", 14), { kind: "create" }]], edits: READY_EDITS });
    expect(openFor(create, rule(43)).map(({ key }) => key)).toContain(mappingKey("insurer", 9));
    expect(create.ready).toBe(false);
  });

  // The spec, "Order of the steps": insurers, create only for an endorsement or template that needs one. Core does not
  // check that the insurer is on the scheme: the endorsement create inserts the input (EndorsementsApi/BLL/
  // EndorsementLibsService.cs:21-24), and the template create checks Insurers_PermittedAsync only
  // (DocumentTemplatesApi/BLL/DocumentTemplateService.cs:47-50). The insurer never joins the scheme.
  it("creates an insurer that an endorsement needs, keeps the endorsement, and still blocks the rule of that insurer", () => {
    const create = existingPlan({ choices: (key) => [[key("insurer", 9), { kind: "create" }], [key("lookup", 14), { kind: "create" }]], edits: READY_EDITS });
    const insurers = create.steps.find(({ kind }) => kind === "insurers");
    expect(insurers?.included).toBe(true);
    expect(insurers?.after).toEqual({ insurers: ["Calder Re"] });
    expect(create.blocked.map(({ key }) => key)).not.toContain(planUnitKey({ kind: "endorsement", sourceId: 22 }));
    expect(create.leftOut.map(({ key }) => key)).not.toContain(planUnitKey({ kind: "endorsement", sourceId: 22 }));
    expect(create.later?.insurers).toEqual([7 + OFFSET]);
    const ready = existingPlan({ choices: (key) => [[key("insurer", 9), { kind: "create" }], [key("lookup", 14), { kind: "create" }]], edits: { leftOutUnits: [rule(45), rule(43)] } });
    expect(ready.ready).toBe(true);
  });

  it("creates no insurer that only a rule needs", () => {
    const create = existingPlan({
      choices: (key) => [[key("insurer", 9), { kind: "create" }], [key("lookup", 14), { kind: "create" }]],
      edits: { leftOutUnits: [rule(45), planUnitKey({ kind: "endorsement", sourceId: 22 })] },
    });
    expect(create.steps.map(({ kind }) => kind)).not.toContain("insurers");
    // Rule 43 names endorsement END2, so it goes with the endorsement. No unit of the plan creates insurer 9.
    expect(create.leftOut.find(({ key }) => key === rule(43))?.reason).toBe(PLAN_TEXT.needs("Endorsement END2: Synth theft cover"));
    expect(create.insurers.find(({ key }) => key === mappingKey("insurer", 9))?.create).toBeUndefined();
  });

  it("keeps an endorsement under a matched insurer that is not on the scheme, and blocks the rule of that insurer", () => {
    const other = existingPlan({ choices: (key) => [[key("insurer", 9), { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }], [key("lookup", 14), { kind: "create" }]], edits: READY_EDITS });
    expect(other.blocked.map(({ key }) => key)).toEqual([rule(43)]);
    expect(other.steps.map(({ kind }) => kind)).not.toContain("insurers");
  });

  it("leaves out a rule that needs a risk group, and names the risk group that is not mapped yet", () => {
    const groupRule = extraRule(48, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
      actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] }],
    });
    const plan = existingPlan({ manifest: { ...MANIFEST, units: [...MANIFEST.units, groupRule.unit] }, records: [...RECORDS, groupRule.record], choices: ON_SCHEME, edits: READY_EDITS });
    expect(plan.leftOut.find(({ key }) => key === rule(48))?.reason).toBe(TARGET_TEXT.riskGroupNotMapped("Buildings"));
  });

  it("is ready when the person leaves out each unit of an insurer that is not on the scheme", () => {
    const other = existingPlan({
      choices: (key) => [[key("insurer", 9), { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }], [key("lookup", 14), { kind: "create" }]],
      edits: { leftOutUnits: [rule(45), rule(43)] },
    });
    expect(other.blocked).toEqual([]);
    expect(other.ready).toBe(true);
  });

  it("blocks a rule that tests a name that is not in the published set, with the name", () => {
    const plan = existingPlan({ manifest: MANIFEST_47, records: [...RECORDS, RULE_47], choices: ON_SCHEME, edits: READY_EDITS });
    expect(plan.ready).toBe(false);
    const open = openFor(plan, rule(47));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ idKind: "question", name: "Roof", open: true, reason: TARGET_TEXT.notInPublished });
    const finding = plan.checks.find(({ id }) => id === "import:mappings")?.findings.find(({ target }) => target === open[0].key);
    expect(finding?.message).toContain("Question Roof");
    // The rules step names the open question too.
    const step = plan.steps.find(({ kind, batch }) => kind === "rules" && batch === "rules-2.json");
    expect(step?.open.map(({ name }) => name)).toContain("Roof");
    const left = existingPlan({ manifest: MANIFEST_47, records: [...RECORDS, RULE_47], choices: ON_SCHEME, edits: { leftOutUnits: [rule(45), rule(47)] } });
    expect(left.ready).toBe(true);
  });

  it("does not check question names against the left-out pages of the bundle", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS });
    expect(plan.checks.find(({ id }) => id === "import:left-out-questions")?.findings).toEqual([]);
  });

  it("gives a proposal that validateProposal accepts", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS });
    expect(validateProposal(importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false })).toEqual([]);
  });
});

describe("buildImportPlan: the import map of an existing target", () => {
  const entry = existingTargetEntry(MANIFEST, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" });

  it("accepts a map whose scheme is matched with target existing, and adds to that scheme", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), entry);
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS, map });
    expect(issue(plan, "import:map-scheme")).toBeUndefined();
    expect(plan.later?.schemeId).toBe(TARGET_SCHEME_ID);
    expect(plan.ready).toBe(true);
  });

  it("still refuses a map whose scheme is matched without target existing", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { ...entry, target: undefined });
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS, map, scheme: null });
    expect(issue(plan, "import:map-scheme")?.blocking).toBe(true);
    expect(plan.later).toBeUndefined();
    expect(plan.ready).toBe(false);
  });

  it("blocks until Assist has read the scheme that the map names", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), entry);
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS, map, scheme: null });
    expect(issue(plan, "import:target-read")?.blocking).toBe(true);
    expect(plan.ready).toBe(false);
  });

  it("refuses a target scheme that differs from the scheme of the map", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { ...entry, targetId: 77001 });
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS, map });
    expect(issue(plan, "import:target-scheme")?.blocking).toBe(true);
    expect(plan.ready).toBe(false);
  });

  it("adds a later batch of the same bundle to the same target scheme", () => {
    // The first run recorded the existing target and the batches of the first session as done.
    let map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), entry);
    for (const batch of MANIFEST.batches.filter(({ file }) => file !== "rules-2.json")) map = addDoneBatch(map, { file: batch.file, sha256: batch.sha256 });
    // Rule 46 generates template Schedule, which the first run created on the target scheme.
    map = addEntry(map, { key: mappingKey("template", 31), idKind: "template", sourceId: 31, name: "Schedule", targetId: 31 + OFFSET, how: "created" });
    const later = existingPlan({ manifest: MANIFEST_47, records: [...RECORDS.filter(({ unit }) => unit.kind === "rule" && [45, 46].includes(unit.sourceId as number)), RULE_47], map, edits: { leftOutUnits: [rule(45), rule(47)] } });
    expect(later.later).toMatchObject({ schemeId: TARGET_SCHEME_ID, existing: true });
    expect(later.steps.map(({ key }) => key)).toEqual(["rules:rules-2.json"]);
    expect(later.ready).toBe(true);
  });

  it("uses the insurers of the target read as the insurers of the scheme", () => {
    const plan = existingPlan({ choices: ON_SCHEME, edits: READY_EDITS, scheme: { ...TARGET_SCHEME, insurers: [7 + OFFSET, 50 + OFFSET] } });
    expect(plan.later?.insurers).toEqual([7 + OFFSET, 50 + OFFSET]);
  });
});
