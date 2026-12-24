import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET } from "../../../test/import-plan";
import { existingPlan, TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { extraRule, RECORDS, TARGET } from "../../../test/import-plan";
import { MANIFEST_47, RULE_47 } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
import { buildImportPlan, NO_EDITS, type ImportEdits } from "./import-plan";
import { buildMappings, reviewMappings, type MappingChoice } from "./mapping";
import { riskGroupItems } from "./risk-group-map";
import type { BundleRecord, Manifest, SourceId } from "./types";
import type { ImportMap } from "./import-map";
import { addEntry, emptyImportMap } from "./import-map";
import { importProposal, planUnitKey } from "./import-plan";
import { mappingKey } from "./mapping";
import { RULE_MATCH_TEXT } from "./rule-match";
import type { TargetScheme } from "./target-scheme";

// Slice 10 Task 7: the rule match in the plan of an import into an existing scheme. The bundle is the synthetic fixture
// of test/import-plan.ts. Rule 46 is under insurer 7, which maps to the scheme insurer 1007, and generates document
// Schedule. Every target rule id is above 90000, so that no source id can pass for a target id.

const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });
const ON_SCHEME = (key: (idKind: string, sourceId: number | null) => string): [string, { kind: "use"; target: { id: number; name: string } } | { kind: "create" }][] => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];

// Rule 46 as Core gives it on the target scheme, after the mapping.
const RULE_46_ON_TARGET = {
  ruleId: 90046,
  schemeId: TARGET_SCHEME_ID,
  insurerId: 7 + OFFSET,
  enabled: false,
  priority: 0,
  conditions: [],
  actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value: "Schedule" }] }],
};
const OTHER_ON_TARGET = { ...RULE_46_ON_TARGET, ruleId: 90050, priority: 10, actions: [{ actionTypeId: 9, parameters: [] }] };
const SCHEME: TargetScheme = {
  ...TARGET_SCHEME,
  rules: [
    { id: 90046, rule: RULE_46_ON_TARGET },
    { id: 90050, rule: OTHER_ON_TARGET },
  ],
};
const READS = new Map<number, unknown>([[90046, RULE_46_ON_TARGET]]);
const LEFT = [rule(45)];

const planOf = (edits: Record<string, unknown> = {}, ruleReads: ReadonlyMap<number, unknown> | undefined = READS) =>
  existingPlan({ choices: ON_SCHEME, scheme: SCHEME, edits: { leftOutUnits: LEFT, ...edits }, ...(ruleReads ? { ruleReads } : {}) });

describe("buildImportPlan: the rule match of an import into an existing scheme", () => {
  it("skips a rule equal to a target rule by default, with the reason, and shows the pair", () => {
    const plan = planOf();
    expect(plan.leftOut.find(({ key }) => key === rule(46))).toMatchObject({ by: "match", reason: RULE_MATCH_TEXT.equal(90046) });
    const row = plan.ruleMatch?.rows.find(({ key }) => key === rule(46));
    expect(row).toMatchObject({ label: "Rule 46", match: "equal", targetId: 90046, choice: "skip" });
    expect(plan.ready).toBe(true);
    // Rule 46 was the only kept rule of rules-2.json, so its step is left out.
    expect(plan.steps.find(({ key }) => key === "rules:rules-2.json")?.included).toBe(false);
  });

  it("adds any other rule by default", () => {
    const plan = planOf();
    for (const id of [42, 43, 44]) {
      expect(plan.ruleMatch?.rows.find(({ key }) => key === rule(id))?.choice).toBe("add");
      expect(plan.leftOut.map(({ key }) => key)).not.toContain(rule(id));
    }
  });

  it("adds an equal rule again when the person chooses Add", () => {
    const plan = planOf({ ruleChoices: { [rule(46)]: "add" } });
    expect(plan.leftOut.map(({ key }) => key)).not.toContain(rule(46));
    expect(plan.steps.find(({ key }) => key === "rules:rules-2.json")?.included).toBe(true);
  });

  it("leaves out another rule when the person chooses Skip", () => {
    const plan = planOf({ ruleChoices: { [rule(42)]: "skip" } });
    expect(plan.leftOut.find(({ key }) => key === rule(42))).toMatchObject({ by: "you", reason: RULE_MATCH_TEXT.youSkip });
  });

  it("is not ready until Assist has read by id each target rule that a match names, and reads no other", () => {
    const plan = planOf({}, new Map());
    expect(plan.ruleMatch?.unverified).toEqual([90046]);
    expect(plan.issues.find(({ id }) => id === "import:rule-reread")).toMatchObject({ blocking: true, reason: RULE_MATCH_TEXT.reread(1) });
    expect(plan.ready).toBe(false);
    expect(planOf().ruleMatch?.unverified).toEqual([]);
    expect(planOf().ruleMatch?.targetRuleIds).toEqual([90046, 90050]);
  });

  it("gives each added rule the source priority, or the person's, with the target rules near it", () => {
    const plan = planOf({ rulePriorities: { [rule(42)]: 12 } });
    const row = plan.ruleMatch?.rows.find(({ key }) => key === rule(42));
    expect(row).toMatchObject({ sourcePriority: 0, priority: 12, priorityValid: true });
    // Rule 42 is under insurer 1007 after the mapping: both target rules are of that insurer.
    expect(row?.near).toEqual([
      { id: 90046, priority: 0 },
      { id: 90050, priority: 10 },
    ]);
    const step = plan.steps.find(({ key }) => key === "rules:rules-1.json");
    expect(step?.notes).toContain(RULE_MATCH_TEXT.priorityNote("Rule 42", 12, 0));
  });

  it("blocks a priority that Core cannot take", () => {
    const plan = planOf({ rulePriorities: { [rule(42)]: 2.5 } });
    expect(plan.issues.find(({ id }) => id === "import:rule-priority")).toMatchObject({ blocking: true, reason: RULE_MATCH_TEXT.badPriority(["Rule 42"]) });
    expect(plan.ready).toBe(false);
  });

  it("does not match a rule that the import map holds, or a target rule that an earlier run created", () => {
    const entry = { key: mappingKey("scheme", 501), idKind: "scheme" as const, sourceId: 501, name: "Synth Home Dev", targetId: TARGET_SCHEME_ID, how: "matched" as const, target: "existing" as const };
    let map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), entry);
    map = addEntry(map, { key: mappingKey("rule", 99), idKind: "rule", sourceId: 99, name: "Rule 99", targetId: 90046, how: "created" });
    const plan = existingPlan({ choices: ON_SCHEME, scheme: SCHEME, edits: { leftOutUnits: LEFT }, map, ruleReads: READS });
    expect(plan.ruleMatch?.rows.find(({ key }) => key === rule(46))).toMatchObject({ match: "none", choice: "add" });
  });

  it("has no rule match in a new-scheme import", () => {
    expect(existingPlan({ choices: ON_SCHEME, scheme: null, edits: { leftOutUnits: LEFT } }).ruleMatch).toBeUndefined();
  });

  it("gives a proposal that validateProposal accepts", () => {
    const plan = planOf({ rulePriorities: { [rule(42)]: 12 } });
    expect(validateProposal(importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false })).toEqual([]);
  });
});

// Slice 10 Tasks 5 and 6 with Task 7: the match uses the question names and the risk groups that the person mapped.
describe("buildImportPlan: the rule match after the question-name and risk-group mappings", () => {
  // Rule 48 sets the commission of risk group 11 (Buildings). The target scheme has Buildings as 1011.
  const GROUP_RULE = extraRule(48, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
    actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] }],
  });
  const groupOnTarget = (id: number, group: number) => ({ ...RULE_46_ON_TARGET, ruleId: id, actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: String(group) }] }] });
  // Rule 47 tests Town and Roof. The person maps Roof to Zone.
  const RENAMED_47 = { ...RULE_46_ON_TARGET, ruleId: 90047, actions: [], conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Town" }, { name: "QuestionName2", value: "Zone" }] }] };

  function build(manifest: Manifest, records: BundleRecord[], scheme: TargetScheme, edits: Partial<ImportEdits> = {}, map?: ImportMap) {
    const target = { ...TARGET, riskGroups: riskGroupItems(scheme) };
    const mappings = buildMappings(manifest, records, target);
    const key = (idKind: string, sourceId: SourceId | null) => mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId)?.key ?? "";
    const choices = new Map<string, MappingChoice>(ON_SCHEME(key));
    return buildImportPlan({
      manifest,
      records,
      review: reviewMappings(mappings, choices, target),
      environment: "dev",
      targetInsurers: TARGET.insurers,
      settingsReadable: true,
      edits: { ...NO_EDITS, leftOutUnits: LEFT, ...edits },
      targetScheme: scheme,
      ruleReads: new Map(scheme.rules.map(({ id, rule: body }) => [id, body])),
      ...(map ? { map } : {}),
    });
  }
  const row = (plan: ReturnType<typeof build>, id: number) => plan.ruleMatch?.rows.find(({ key }) => key === rule(id));

  it("pairs a rule as equal after its mapped question name", () => {
    const scheme: TargetScheme = { ...TARGET_SCHEME, rules: [{ id: 90047, rule: RENAMED_47 }] };
    expect(row(build(MANIFEST_47, [...RECORDS, RULE_47], scheme, { questionNames: { Roof: "Zone" } }), 47)).toMatchObject({ match: "equal", targetId: 90047, choice: "skip" });
    // Without the mapping, the name stays Roof and the rule is only similar.
    expect(row(build(MANIFEST_47, [...RECORDS, RULE_47], scheme), 47)?.match).not.toBe("equal");
  });

  it("pairs a rule as equal after its risk group matched by name on the target scheme", () => {
    const scheme: TargetScheme = { ...TARGET_SCHEME, rules: [{ id: 90048, rule: groupOnTarget(90048, 11 + OFFSET) }] };
    const plan = build({ ...MANIFEST, units: [...MANIFEST.units, GROUP_RULE.unit] }, [...RECORDS, GROUP_RULE.record], scheme);
    expect(row(plan, 48)).toMatchObject({ match: "equal", targetId: 90048 });
  });

  it("pairs a rule as equal after its risk group from the import map", () => {
    const scheme: TargetScheme = { ...TARGET_SCHEME, riskGroups: [{ id: 77 + OFFSET, name: "Contents" }], rules: [{ id: 90048, rule: groupOnTarget(90048, 77 + OFFSET) }] };
    const map = addEntry(addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home Dev", targetId: TARGET_SCHEME_ID, how: "matched", target: "existing" }), {
      key: mappingKey("risk-group", 11),
      idKind: "risk-group",
      sourceId: 11,
      name: "Buildings",
      targetId: 77 + OFFSET,
      how: "matched",
    });
    const plan = build({ ...MANIFEST, units: [...MANIFEST.units, GROUP_RULE.unit] }, [...RECORDS, GROUP_RULE.record], scheme, {}, map);
    expect(row(plan, 48)).toMatchObject({ match: "equal", targetId: 90048 });
  });
});
