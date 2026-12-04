import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET } from "../../../test/import-plan";
import { existingPlan, TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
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
    expect(validateProposal(importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }))).toEqual([]);
  });
});
