import { describe, expect, it } from "vitest";
import { isPriority, nearRules, pairRules, RULE_MATCH_TEXT, ruleMatchPlan, type MatchSource } from "./rule-match";

// Slice 10 Task 7: the rule match, the skip, and the priority of each added rule. Plan: docs/specs/doing/
// slice-10-copy-gaps-plan.md, Task 7. Spec: Part A, "Rule match" and "Priority". Every value is synthetic. Each target
// rule id is above 90000, so that no source id can pass for a target id.

type Json = Record<string, unknown>;

// A rule body after the mapping: target insurer 1007, one Get Answer condition and one action.
const body = (over: Json = {}, value = "Town"): Json => ({
  insurerId: 1007,
  enabled: true,
  priority: 5,
  conditions: [{ conditionTypeId: 4, operator: "=", testValue: "1", parameters: [{ name: "QuestionName", value }] }],
  actions: [{ actionTypeId: 9, parameters: [{ name: "Message", value: "Refer" }] }],
  ...over,
});
const target = (id: number, over: Json = {}, value = "Town") => ({ id, rule: { ruleId: id, schemeId: 1501, ...body(over, value) } });
const source = (n: number, over: Json = {}, value = "Town"): MatchSource => ({ key: `rule-${n}`, label: `Rule ${n}`, body: body(over, value) });

describe("pairRules", () => {
  it("pairs equal rules one to one, in priority order", () => {
    const sources = [source(2, { priority: 8 }), source(1, { priority: 3 }), source(3, { priority: 3 })];
    const targets = [target(90003, { priority: 8 }), target(90002, { priority: 3 }), target(90001, { priority: 3 })];
    const pairs = pairRules(sources, targets);
    // Two sources and two targets at priority 3: the first source in bundle order takes the lower target id.
    expect(pairs.get("rule-1")).toEqual({ match: "equal", targetId: 90001 });
    expect(pairs.get("rule-3")).toEqual({ match: "equal", targetId: 90002 });
    expect(pairs.get("rule-2")).toEqual({ match: "equal", targetId: 90003 });
  });

  it("pairs a second equal source with nothing when the target has one equal rule", () => {
    const pairs = pairRules([source(1), source(2)], [target(90001)]);
    expect(pairs.get("rule-1")).toEqual({ match: "equal", targetId: 90001 });
    expect(pairs.get("rule-2")).toEqual({ match: "none" });
  });

  it("gives a candidate pair for the same insurer and the same types in the same order, with other values", () => {
    const pairs = pairRules([source(1, {}, "Zone")], [target(90001)]);
    expect(pairs.get("rule-1")).toEqual({ match: "similar", targetId: 90001, differs: ["parameter values"] });
  });

  it("gives a candidate pair, not an equal one, for a row field difference, and names each field", () => {
    const pairs = pairRules([source(1, { enabled: false, caseRecordType: "Quote" })], [target(90001)]);
    expect(pairs.get("rule-1")).toEqual({ match: "similar", targetId: 90001, differs: ["Enabled", "CaseRecordType"] });
  });

  it("gives no pair for another insurer, another type, or another order", () => {
    // The spec, "Rule match": equal keeps the order of the conditions and actions (review R2). sameRule in
    // import-rules.ts does not count the order, so the match does not use it.
    const twoConditions = (first: number, second: number, value: string) => ({
      conditions: [
        { conditionTypeId: first, parameters: [{ name: "Value", value }] },
        { conditionTypeId: second, parameters: [] },
      ],
    });
    expect(pairRules([source(1, { insurerId: 1050 })], [target(90001)]).get("rule-1")).toEqual({ match: "none" });
    expect(pairRules([source(1, { actions: [{ actionTypeId: 10, parameters: [] }] })], [target(90001)]).get("rule-1")).toEqual({ match: "none" });
    expect(pairRules([source(1, twoConditions(4, 5, "A"))], [target(90001, twoConditions(5, 4, "B"))]).get("rule-1")).toEqual({ match: "none" });
    // Only the order differs: no pair.
    const inOrder = { conditions: [{ conditionTypeId: 4, parameters: [] }, { conditionTypeId: 5, parameters: [] }] };
    const reversed = { conditions: [{ conditionTypeId: 5, parameters: [] }, { conditionTypeId: 4, parameters: [] }] };
    expect(pairRules([source(1, inOrder)], [target(90001, reversed)]).get("rule-1")).toEqual({ match: "none" });
    const twoActions = (first: number, second: number) => ({ actions: [{ actionTypeId: first, parameters: [] }, { actionTypeId: second, parameters: [] }] });
    expect(pairRules([source(1, twoActions(9, 10))], [target(90001, twoActions(10, 9))]).get("rule-1")).toEqual({ match: "none" });
    expect(pairRules([source(1, twoActions(9, 10))], [target(90001, twoActions(9, 10))]).get("rule-1")).toEqual({ match: "equal", targetId: 90001 });
    expect(pairRules([source(1, twoConditions(4, 5, "A"))], [target(90001, twoConditions(4, 5, "B"))]).get("rule-1")).toMatchObject({ match: "similar" });
  });

  it("matches insurer 0 only with a target rule of insurer 0", () => {
    expect(pairRules([source(1, { insurerId: 0 })], [target(90001, { insurerId: 0 })]).get("rule-1")).toEqual({ match: "equal", targetId: 90001 });
    expect(pairRules([source(1, { insurerId: 0 })], [target(90001)]).get("rule-1")).toEqual({ match: "none" });
  });

  it("does not count a deleted condition of a target rule", () => {
    const deleted = { conditions: [...(body().conditions as Json[]), { conditionTypeId: 7, deletedById: 12, parameters: [] }] };
    expect(pairRules([source(1)], [target(90001, deleted)]).get("rule-1")).toEqual({ match: "equal", targetId: 90001 });
  });

  it("gives no pair for a source whose body did not remap", () => {
    expect(pairRules([{ key: "rule-1", label: "Rule 1", body: undefined }], [target(90001)]).get("rule-1")).toEqual({ match: "none" });
  });

  it("pairs a candidate with the target rule of the nearest priority, one to one", () => {
    const pairs = pairRules([source(1, { priority: 20 }, "Zone"), source(2, { priority: 20 }, "Zone")], [target(90001, { priority: 5 }), target(90002, { priority: 18 })]);
    expect(pairs.get("rule-1")).toMatchObject({ match: "similar", targetId: 90002 });
    expect(pairs.get("rule-2")).toMatchObject({ match: "similar", targetId: 90001 });
  });
});

describe("nearRules", () => {
  it("gives the target rules of the same insurer next to the priority, in priority order", () => {
    const targets = [target(90001, { priority: 1 }), target(90002, { priority: 4 }), target(90003, { priority: 5 }), target(90004, { priority: 9 }), target(90005, { priority: 12 }), target(90006, { priority: 30 }), target(90007, { priority: 6, insurerId: 1050 })];
    expect(nearRules(targets, 1007, 6)).toEqual([
      { id: 90002, priority: 4 },
      { id: 90003, priority: 5 },
      { id: 90004, priority: 9 },
      { id: 90005, priority: 12 },
    ]);
    expect(nearRules(targets, 1050, 6)).toEqual([{ id: 90007, priority: 6 }]);
    expect(nearRules(targets, 0, 6)).toEqual([]);
  });
});

describe("isPriority", () => {
  it("accepts a whole number in the range of a C# int, as Core's Priority is (RulesApi/Models/Rule.cs:26)", () => {
    expect(isPriority(0)).toBe(true);
    expect(isPriority(-5)).toBe(true);
    expect(isPriority(2147483647)).toBe(true);
    expect(isPriority(2147483648)).toBe(false);
    expect(isPriority(1.5)).toBe(false);
    expect(isPriority(Number.NaN)).toBe(false);
  });
});

describe("ruleMatchPlan", () => {
  const plan = (sources: MatchSource[], targets: ReturnType<typeof target>[], extra: Partial<Parameters<typeof ruleMatchPlan>[0]> = {}) =>
    ruleMatchPlan({ sources, targets, reads: new Map(targets.map(({ id, rule }) => [id, rule])), mapped: new Set(), ...extra });

  it("skips an equal rule by default, and adds any other rule by default", () => {
    const result = plan([source(1), source(2, {}, "Zone"), source(3, { insurerId: 1050 })], [target(90001), target(90002)]);
    expect(result.rows.map(({ key, match, choice }) => [key, match, choice])).toEqual([
      ["rule-1", "equal", "skip"],
      ["rule-2", "similar", "add"],
      ["rule-3", "none", "add"],
    ]);
    expect(result.skipped.get("rule-1")).toEqual({ by: "match", reason: RULE_MATCH_TEXT.equal(90001) });
    expect(result.skipped.has("rule-2")).toBe(false);
  });

  it("follows the person's choice: add an equal rule, skip any other rule", () => {
    const result = plan([source(1), source(2, {}, "Zone")], [target(90001), target(90002)], { choices: { "rule-1": "add", "rule-2": "skip" } });
    expect(result.rows.map(({ choice }) => choice)).toEqual(["add", "skip"]);
    expect(result.skipped.has("rule-1")).toBe(false);
    expect(result.skipped.get("rule-2")).toEqual({ by: "you", reason: RULE_MATCH_TEXT.youSkip });
  });

  it("gives the source priority by default and the person's priority when set, with the target rules near it", () => {
    const result = plan([source(1, { priority: 5 }, "Zone")], [target(90001, { priority: 2 }), target(90002, { priority: 40 })], { priorities: { "rule-1": 30 } });
    expect(result.rows[0]).toMatchObject({ sourcePriority: 5, priority: 30, priorityValid: true, near: [{ id: 90001, priority: 2 }, { id: 90002, priority: 40 }] });
    expect(plan([source(1, { priority: 5 }, "Zone")], []).rows[0]).toMatchObject({ sourcePriority: 5, priority: 5 });
    expect(plan([source(1)], [], { priorities: { "rule-1": 1.5 } }).rows[0].priorityValid).toBe(false);
  });

  it("lists each named target rule that Assist has not read by id, and only those", () => {
    const targets = [target(90001), target(90002, {}, "Zone"), target(90003, { insurerId: 1050 })];
    const result = ruleMatchPlan({ sources: [source(1), source(2, { priority: 9 })], targets, reads: new Map(), mapped: new Set() });
    // 90001 is equal to rule 1. 90002 is the candidate of rule 2. 90003 is named by no rule, so Assist does not read it.
    expect(result.unverified).toEqual([90001, 90002]);
    expect(result.targetRuleIds).toEqual([90001, 90002, 90003]);
  });

  it("builds the signature again from the read by id (R9)", () => {
    // The list shows the rule as equal. The read by id marks its condition as deleted, so it is not equal.
    const listed = target(90001);
    const read = { ...listed.rule, conditions: [{ ...(body().conditions as Json[])[0], deletedById: 3 }] };
    const result = ruleMatchPlan({ sources: [source(1)], targets: [listed], reads: new Map([[90001, read]]), mapped: new Set() });
    expect(result.rows[0]).toMatchObject({ match: "none", choice: "add" });
    expect(result.unverified).toEqual([]);
  });

  it("warns when the person's priority makes an added rule equal to a target rule (review O2)", () => {
    // Rule 1 differs from 90001 only in its priority, so it is similar. At priority 5 it is equal to 90001.
    const result = plan([source(1, { priority: 9 })], [target(90001)], { priorities: { "rule-1": 5 } });
    expect(result.rows[0]).toMatchObject({ match: "similar", choice: "add", duplicateOf: 90001 });
    expect(plan([source(1, { priority: 9 })], [target(90001)]).rows[0].duplicateOf).toBeUndefined();
    // A skipped rule is not created, so it gets no warning.
    expect(plan([source(1)], [target(90001)]).rows[0].duplicateOf).toBeUndefined();
    expect(RULE_MATCH_TEXT.duplicate(5, 90001)).toContain("rule 90001");
  });

  it("gives the planned priority of each kept rule, the rules of the import map too (review R1)", () => {
    const result = ruleMatchPlan({ sources: [source(1)], targets: [], reads: new Map(), mapped: new Set(), priorities: { "rule-1": 12, "rule-2": 50 }, held: [{ key: "rule-2", priority: 10 }, { key: "rule-3", priority: 4 }] });
    expect(result.priorities).toEqual({ "rule-1": 12, "rule-2": 50, "rule-3": 4 });
    expect(result.rows.map(({ key }) => key)).toEqual(["rule-1"]);
  });

  it("leaves out a target rule that the import map holds, because an earlier run of the bundle created it", () => {
    const result = plan([source(1)], [target(90001)], { mapped: new Set([90001]) });
    expect(result.rows[0]).toMatchObject({ match: "none", choice: "add" });
  });
});
