import { describe, expect, it } from "vitest";
import { validateProposal } from "../validate-proposal";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "./import-plan";
import { buildMappings, reviewMappings, SAME_ID_KINDS, type MappingChoice, type MappingTarget } from "./mapping";
import { LOOKUP_UNMOVED_TEXT, REFERENCE_REASON } from "./scheme";
import type { BundleRecord, Manifest, ManifestUnit, SourceId, UnitKey } from "./types";

// Slice 7 Task 8: the import proposal. Synthetic data only. No value comes from inputs/.
// Every target id differs from its source id by a fixed offset, so that a leaked source id fails a test. The exceptions
// are SAME_ID_KINDS: the primary category and the condition and action types.

const OFFSET = 1000;
const COLUMNS = [{ position: 0, name: "Postcode", dataType: "nvarchar" }];

const rule = (id: number, insurerId: number, slots: BundleRecord["sourceIds"], body: Record<string, unknown>): BundleRecord => ({
  unit: { kind: "rule", sourceId: id },
  sourceIds: [{ path: "ruleId", idKind: "rule", sourceId: id }, { path: "insurerId", idKind: "insurer", sourceId: insurerId }, ...slots],
  body: { insurerId, ...body },
});

const endorse = (value: string) => ({ actions: [{ actionTypeId: 3, parameters: [{ name: "EndorsementValue", value }] }] });
const endorseSlot = { path: "actions.0.actionTypeId", idKind: "action-type" as const, sourceId: 3, name: "Include Endorsement" };
const documentAction = (value: string) => ({ actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value }] }] });
const documentSlot = { path: "actions.0.actionTypeId", idKind: "action-type" as const, sourceId: 23, name: "Generate Document" };

const RECORDS: BundleRecord[] = [
  { unit: { kind: "lookup", sourceId: 3 }, sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 3 }], body: { displayName: "Synth Postcodes", columns: COLUMNS, rows: [] } },
  {
    unit: { kind: "lookup", sourceId: 5, part: 0, parts: 2 },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 5 }],
    body: { displayName: "Synth Towns", columns: COLUMNS, rows: [["A"]] },
  },
  { unit: { kind: "lookup", sourceId: 5, part: 1, parts: 2 }, sourceIds: [], body: { displayName: "Synth Towns", columns: COLUMNS, rows: [["B"]] } },
  {
    unit: { kind: "endorsement", sourceId: 21 },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 21 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 7 },
    ],
    body: { schemeId: 501, insurerId: 7, identifier: "END1" },
  },
  {
    unit: { kind: "endorsement", sourceId: 22 },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 22 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 9 },
    ],
    body: { schemeId: 501, insurerId: 9, identifier: "END2" },
  },
  { unit: { kind: "template", sourceId: 31 }, sourceIds: [{ path: "documentTemplateId", idKind: "template", sourceId: 31 }], body: { name: "Schedule" } },
  {
    unit: { kind: "question-set", sourceId: 900 },
    sourceIds: [
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "questionSetId", idKind: "question-set", sourceId: 900 },
      { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Buildings" },
    ],
    body: { riskGroups: [{ name: "Buildings" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-1" },
    sourceIds: [
      { path: "riskGroupId", idKind: "risk-group", sourceId: 11 },
      { path: "questions.0.fileLookup", idKind: "lookup", sourceId: 5, match: "5", at: 0 },
    ],
    body: { name: "Property", questions: [{ name: "Town", fileLookup: "5" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-2" },
    sourceIds: [{ path: "questions.0.fileLookup", idKind: "lookup", sourceId: 16, match: "16", at: 0 }],
    body: { name: "Flood", questions: [{ name: "Zone", fileLookup: "16" }] },
  },
  {
    unit: { kind: "page", sourceId: "p-3" },
    sourceIds: [{ path: "questions.0.text", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 }],
    body: { name: "Documents", questions: [{ name: "Doc", text: "DOCUMENTTEMPLATE_ID_31" }] },
  },
  { unit: { kind: "page", sourceId: "p-4" }, sourceIds: [], body: { name: "Main", questions: [] } },
  rule(
    42,
    7,
    [
      { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
      { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3", at: 0 },
      endorseSlot,
    ],
    { conditions: [{ conditionTypeId: 4, testValue: "3" }], ...endorse("END1/END8") },
  ),
  rule(43, 9, [endorseSlot], endorse("END2")),
  rule(44, 0, [documentSlot, { path: "conditions.0.testValue", idKind: "lookup", sourceId: 14, match: "14", at: 0 }], {
    conditions: [{ testValue: "14" }],
    ...documentAction("Missing Doc"),
  }),
  rule(45, 12, [], {}),
  rule(46, 7, [documentSlot], documentAction("Schedule")),
];

const BATCH_OF: [string, UnitKey[]][] = [
  ["lookups-1.json", [{ kind: "lookup", sourceId: 3 }, { kind: "lookup", sourceId: 5, part: 0, parts: 2 }]],
  ["lookups-2.json", [{ kind: "lookup", sourceId: 5, part: 1, parts: 2 }]],
  ["endorsements-1.json", [{ kind: "endorsement", sourceId: 21 }, { kind: "endorsement", sourceId: 22 }]],
  ["templates-1.json", [{ kind: "template", sourceId: 31 }]],
  [
    "question-set-1.json",
    [
      { kind: "question-set", sourceId: 900 },
      { kind: "page", sourceId: "p-1" },
      { kind: "page", sourceId: "p-2" },
      { kind: "page", sourceId: "p-3" },
      { kind: "page", sourceId: "p-4" },
    ],
  ],
  ["rules-1.json", [{ kind: "rule", sourceId: 42 }, { kind: "rule", sourceId: 43 }, { kind: "rule", sourceId: 44 }]],
  ["rules-2.json", [{ kind: "rule", sourceId: 45 }, { kind: "rule", sourceId: 46 }]],
];

const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-plan-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-30T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [
      { sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
      { sourceId: 9, name: "Calder Re", prefix: "CR", policyRefPrefix: "CRP", fullname: "Calder Re Limited", regulator: null, tradeDeclaration: null },
    ],
  },
  cut: { kinds: ["question-set", "rules", "endorsements", "lookups", "templates"], riskGroups: [], insurers: [] },
  units: BATCH_OF.flatMap(([batch, units]) => units.map((unit): ManifestUnit => ({ ...unit, batch }))),
  batches: BATCH_OF.map(([file, units], index) => ({
    file,
    kinds: [],
    unitCount: units.length,
    bytes: 1,
    sha256: "0",
    dependsOn: index === 0 ? [] : [BATCH_OF[0][0]],
  })),
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "insurer", sourceId: 9, name: "Calder Re", held: true },
    { kind: "insurer", sourceId: 0, name: "", held: false },
    { kind: "insurer", sourceId: 12, name: "", held: false },
    { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: true },
    { kind: "lookup", sourceId: 5, name: "Synth Towns", held: true },
    { kind: "lookup", sourceId: 14, name: "Synth Flood", held: false, reason: LOOKUP_UNMOVED_TEXT.referenceOnly, lookup: { columns: COLUMNS, rowCount: 400000 } },
    { kind: "lookup", sourceId: 16, name: "", held: false, reason: LOOKUP_UNMOVED_TEXT.forbidden },
    { kind: "endorsement", sourceId: 21, name: "END1", held: true },
    { kind: "endorsement", sourceId: 22, name: "END2", held: true },
    { kind: "endorsement", sourceId: null, byName: true, name: "END8", held: false, reason: REFERENCE_REASON.otherInsurer },
    { kind: "template", sourceId: 31, name: "Schedule", held: true },
    { kind: "template", sourceId: null, byName: true, name: "Missing Doc", held: false, reason: REFERENCE_REASON.noTemplate },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
    { kind: "action-type", sourceId: 3, name: "Include Endorsement", held: false },
    { kind: "action-type", sourceId: 23, name: "Generate Document", held: false },
  ],
  unmoved: [{ kind: "lookup", sourceId: 16, reason: LOOKUP_UNMOVED_TEXT.forbidden }],
};

const TARGET: MappingTarget = {
  environment: "dev",
  insurers: [
    { id: 7 + OFFSET, name: "Synth Insurer" },
    { id: 50 + OFFSET, name: "Other Re" },
  ],
  lookups: [
    { id: 3 + OFFSET, name: "Synth Postcodes" },
    { id: 99 + OFFSET, name: "Synth Other" },
  ],
  lookupColumns: new Map<number, readonly unknown[] | "unread">([[3 + OFFSET, COLUMNS]]),
  types: undefined,
};

const MAPPINGS = buildMappings(MANIFEST, RECORDS, TARGET);
const keyOf = (idKind: string, sourceId: SourceId | null, name?: string): string => {
  const found = MAPPINGS.find((item) => item.idKind === idKind && item.sourceId === sourceId && (name === undefined || item.name === name));
  if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
  return found.key;
};

// The choices that resolve every mapping that is not a template: create Calder Re, and create Synth Flood empty.
const RESOLVING: [string, MappingChoice][] = [
  [keyOf("insurer", 9), { kind: "create" }],
  [keyOf("lookup", 14), { kind: "create" }],
];
// The units that stay blocked after RESOLVING: rule 45 (insurer 12, not on the scheme) and the two units that need a
// template before Task 14.
const BLOCKED_UNITS = [planUnitKey({ kind: "rule", sourceId: 45 }), planUnitKey({ kind: "page", sourceId: "p-3" }), planUnitKey({ kind: "rule", sourceId: 46 })];

function plan(choices: [string, MappingChoice][] = [], edits: Partial<ImportEdits> = {}): ImportPlan {
  const review = reviewMappings(MAPPINGS, new Map(choices), TARGET);
  return buildImportPlan({ manifest: MANIFEST, records: RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, edits: { ...NO_EDITS, ...edits } });
}

function proposalOf(built: ImportPlan) {
  return importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
}

const READY = (): ImportPlan => plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });

function step(built: ImportPlan, key: string) {
  const found = built.steps.find((item) => item.key === key);
  if (!found) throw new Error(`no step ${key}`);
  return found;
}

describe("buildImportPlan: the steps", () => {
  it("has one step per kind per batch, in the order insurers, scheme, lookups, endorsements, question set, Publish, rules", () => {
    const built = READY();
    expect(built.steps.map(({ key }) => key)).toEqual([
      "insurers",
      "scheme",
      "empty-lookups",
      "lookups:lookups-1.json",
      "lookups:lookups-2.json",
      "endorsements:endorsements-1.json",
      "question-set:question-set-1.json",
      "publish",
      "rules:rules-1.json",
      "rules:rules-2.json",
    ]);
    expect(built.steps.map(({ n }) => n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("has no insurer step when no insurer is created", () => {
    expect(plan().steps.some(({ key }) => key === "insurers")).toBe(false);
  });

  it("names the count of each step, and counts a reused lookup apart", () => {
    const built = READY();
    expect(step(built, "insurers").count).toBe(1);
    expect(step(built, "scheme").count).toBe(1);
    expect(step(built, "empty-lookups").count).toBe(1);
    const lookups = step(built, "lookups:lookups-1.json");
    expect(lookups.count).toBe(1);
    expect(lookups.reused).toBe(1);
    expect(step(built, "endorsements:endorsements-1.json").count).toBe(2);
    expect(step(built, "rules:rules-1.json").count).toBe(3);
  });

  it("names the dependencies of each step by step number", () => {
    const built = READY();
    expect(step(built, "scheme").dependsOn).toEqual([1]);
    expect(step(built, "lookups:lookups-2.json").dependsOn).toEqual([4]);
    expect(step(built, "endorsements:endorsements-1.json").dependsOn).toEqual([1, 2]);
    expect(step(built, "question-set:question-set-1.json").dependsOn).toEqual([2, 4, 5]);
    expect(step(built, "publish").dependsOn).toEqual([7]);
    // Lookup 3 is reused, so rule 42 does not wait for a lookup step. Rule 44 needs the empty lookup.
    expect(step(built, "rules:rules-1.json").dependsOn).toEqual([1, 2, 3, 6, 7]);
  });

  it("lists the source ids that each step needs", () => {
    const needs = step(READY(), "rules:rules-1.json").needs.map(({ idKind, sourceId }) => `${idKind} ${String(sourceId)}`);
    for (const item of ["insurer 7", "insurer 9", "insurer 0", "lookup 3", "lookup 14", "endorsement 21", "endorsement 22", "condition-type 4", "action-type 3", "scheme 501"]) {
      expect(needs, item).toContain(item);
    }
  });

  it("turns Publish off by default, and on when the person chooses it", () => {
    expect(step(READY(), "publish").included).toBe(false);
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, publish: true });
    expect(step(built, "publish").included).toBe(true);
    expect(validateProposal(proposalOf(built))).toEqual([]);
  });
});

describe("buildImportPlan: blocked, then ready", () => {
  it("blocks each step whose source ids have no mapping, and is not ready", () => {
    const built = plan();
    expect(built.ready).toBe(false);
    const open = (key: string) => step(built, key).open.map(({ idKind, sourceId, name }) => `${idKind} ${String(sourceId ?? name)}`);
    expect(open("scheme")).toEqual(["insurer 9"]);
    expect(open("endorsements:endorsements-1.json")).toEqual(["insurer 9"]);
    expect(open("rules:rules-1.json")).toEqual(["insurer 9", "lookup 14"]);
    expect(open("rules:rules-2.json")).toEqual(["insurer 12", "template 31"]);
    expect(open("question-set:question-set-1.json")).toEqual(["template 31"]);
    const ids = validateProposal(proposalOf(built)).map(({ id }) => id);
    expect(ids).toContain("check:import:mappings");
    expect(ids.some((id) => id.startsWith("validate:"))).toBe(false);
  });

  it("blocks a unit that needs a template, because template import comes in a later task", () => {
    const built = plan(RESOLVING);
    expect(built.ready).toBe(false);
    const blocked = built.blocked.map(({ label }) => label);
    expect(blocked).toEqual(expect.arrayContaining(["Rule 45", "Rule 46", "Page Documents"]));
    expect(built.blocked.find(({ label }) => label === "Rule 46")?.open[0].reason).toMatch(/template/i);
  });

  it("is ready when the person leaves out each unit that needs an open mapping, and lists each unit left out with the reason", () => {
    const built = READY();
    expect(built.ready).toBe(true);
    expect(built.blocked).toEqual([]);
    const proposal = proposalOf(built);
    expect(validateProposal(proposal)).toEqual([]);
    const leftOut = new Map(built.leftOut.map(({ label, by, reason }) => [label, { by, reason }]));
    for (const label of ["Rule 45", "Rule 46", "Page Documents"]) expect(leftOut.get(label)?.by, label).toBe("you");
    expect(leftOut.get("Template Schedule")?.reason).toMatch(/later task/i);
    for (const { reason } of built.leftOut) expect(reason).not.toBe("");
  });

  it("leaves out each unit of a removed insurer, so that the insurer does not block", () => {
    const built = plan([[keyOf("lookup", 14), { kind: "create" }]], { leftOutUnits: BLOCKED_UNITS, removedInsurers: [keyOf("insurer", 9)] });
    expect(built.ready).toBe(true);
    expect(built.steps.some(({ key }) => key === "insurers")).toBe(false);
    const leftOut = new Map(built.leftOut.map(({ label, by }) => [label, by]));
    expect(leftOut.get("Endorsement END2")).toBe("insurer");
    expect(leftOut.get("Rule 43")).toBe("insurer");
  });
});

describe("buildImportPlan: leaving out a part", () => {
  it("leaves out each step that depends on a left-out step, and says why", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["question-set:question-set-1.json"], publish: true });
    expect(step(built, "question-set:question-set-1.json").leftOut?.by).toBe("you");
    for (const key of ["publish", "rules:rules-1.json"]) {
      const item = step(built, key);
      expect(item.included, key).toBe(false);
      expect(item.leftOut?.by, key).toBe("dependency");
      expect(item.leftOut?.reason, key).toMatch(/step 7/);
    }
    expect(built.ready).toBe(true);
    expect(validateProposal(proposalOf(built))).toEqual([]);
  });

  it("leaves out the whole lookup, and each unit that needs it, when a step with one part of it is left out", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["lookups:lookups-1.json"] });
    const later = step(built, "lookups:lookups-2.json");
    expect(later.included).toBe(false);
    expect(later.leftOut?.reason).toMatch(/step 4/);
    const page = built.leftOut.find(({ label }) => label === "Page Property");
    expect(page?.by).toBe("dependency");
    expect(page?.reason).toMatch(/Synth Towns/);
    // The question set still goes, less that page.
    expect(step(built, "question-set:question-set-1.json").included).toBe(true);
  });

  it("puts a unit back when the person removes it from the left-out list", () => {
    const built = plan(RESOLVING, { leftOutUnits: [] });
    expect(built.leftOut.some(({ label }) => label === "Rule 45")).toBe(false);
    expect(built.blocked.some(({ label }) => label === "Rule 45")).toBe(true);
  });
});

describe("buildImportPlan: broken on the source too", () => {
  it("lists each broken reference, and does not block a unit that names one by name", () => {
    const built = READY();
    expect(built.broken.map(({ idKind, name, sourceId }) => `${idKind} ${name || String(sourceId)}`).sort()).toEqual(["endorsement END8", "lookup 16", "template Missing Doc"]);
    const kept = (label: string) => !built.leftOut.some((item) => item.label === label) && !built.blocked.some((item) => item.label === label);
    expect(kept("Rule 42")).toBe(true);
    expect(kept("Rule 44")).toBe(true);
  });

  it("leaves out a unit that names a broken lookup by id, with the reason, and never sends the source id", () => {
    const built = READY();
    const page = built.leftOut.find(({ label }) => label === "Page Flood");
    expect(page?.by).toBe("broken");
    expect(page?.reason).toMatch(/source id/i);
    expect(built.ready).toBe(true);
  });

  it("keeps the unit when the person picks a target lookup for the broken lookup", () => {
    const built = plan([...RESOLVING, [keyOf("lookup", 16), { kind: "use", target: { id: 99 + OFFSET, name: "Synth Other" } }]], { leftOutUnits: BLOCKED_UNITS });
    expect(built.leftOut.some(({ label }) => label === "Page Flood")).toBe(false);
    expect(built.broken.some(({ sourceId }) => sourceId === 16)).toBe(false);
  });
});

describe("buildImportPlan: the scheme", () => {
  it("creates the scheme with target ids only: the matched insurer, the new insurer, and the category by the same id", () => {
    const scheme = step(READY(), "scheme");
    expect(scheme.after).toEqual({ name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, "new: Calder Re"] });
    expect(SAME_ID_KINDS.has("primary-category")).toBe(true);
  });

  it("adds a target insurer, and refuses an insurer that the target does not have", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, addedInsurers: [{ id: 50 + OFFSET, name: "Other Re" }, { id: 9, name: "Calder Re" }] });
    expect(step(built, "scheme").after).toEqual({ name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, "new: Calder Re", 50 + OFFSET] });
  });

  it("takes a new name, and fails the name check for an empty name or a name over 64 characters", () => {
    const renamed = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, schemeName: "Synth Home 2027" });
    expect(renamed.schemeName).toBe("Synth Home 2027");
    expect(step(renamed, "scheme").after?.name).toBe("Synth Home 2027");
    expect(renamed.ready).toBe(true);
    for (const name of ["", "   ", "x".repeat(65)]) {
      const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, schemeName: name });
      expect(built.ready, JSON.stringify(name)).toBe(false);
      expect(built.checks.find(({ id }) => id === "import:scheme-name")?.state).toBe("failed");
    }
  });

  it("never gives a source id as the target of a mapped need, apart from the same-id kinds and insurer 0", () => {
    for (const item of READY().steps.flatMap(({ needs }) => needs)) {
      if (item.target && item.sourceId !== 0 && !SAME_ID_KINDS.has(item.idKind)) expect(item.target.id, `${item.idKind} ${String(item.sourceId)}`).not.toBe(item.sourceId);
    }
  });
});

describe("buildImportPlan: checks", () => {
  it("notes each empty lookup create with the units that use it", () => {
    const check = READY().checks.find(({ id }) => id === "import:empty-lookups");
    expect(check?.level).toBe("warn");
    expect(check?.state).toBe("failed");
    expect(check?.findings[0].message).toMatch(/Rule 44/);
  });

  it("names its source for each check", () => {
    for (const check of READY().checks) expect(check.source.trim(), check.id).not.toBe("");
  });
});

describe("importProposal", () => {
  it("gives a proposal that validateProposal accepts, with a create step for each kind and a save step for the question set", () => {
    const proposal = proposalOf(READY());
    expect(validateProposal(proposal)).toEqual([]);
    expect(proposal.environment).toBe("dev");
    expect(proposal.accountId).toBe("4471");
    expect(proposal.result).toBeNull();
    expect(proposal.change.steps.map(({ operation }) => operation)).toEqual([
      "create",
      "create",
      "create",
      "create",
      "create",
      "create",
      "question-set.save",
      "question-set.publish",
      "create",
      "create",
    ]);
    for (const item of proposal.change.steps) expect(item.destination).toEqual({ environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "4471" });
  });

  it("marks each left-out step as not included", () => {
    const proposal = proposalOf(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["question-set:question-set-1.json"] }));
    const included = new Map(proposal.change.steps.map(({ n, included }) => [n, included]));
    expect(included.get(7)).toBe(false);
    expect(included.get(9)).toBe(false);
    expect(included.get(2)).toBe(true);
  });
});
