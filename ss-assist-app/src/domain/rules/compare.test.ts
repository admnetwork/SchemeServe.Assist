import { describe, expect, it } from "vitest";
import { byRunOrder, pairKey, pairRules, ruleKey, switchedOffCount, switchedOnRulesOf } from "./compare";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "./types";
import { cpuTimer } from "../../../test/cpu-time";

// Synthetic rules. No value comes from inputs/.
function parameter(parameterValueId: number, name: string, value: string | null): RuleParameter {
  return { parameterValueId, name, value };
}

function condition(conditionId: number, fields: Partial<RuleCondition> = {}): RuleCondition {
  return {
    conditionId,
    conditionTypeId: 3,
    conditionTypeName: "Get Answer",
    operator: { known: true, name: "Equal_To" },
    testValue: "Yes",
    parameters: [parameter(conditionId * 10, "QuestionName", "SynthFlatRoof"), parameter(conditionId * 10 + 1, "FormulaOne", "")],
    ...fields,
  };
}

function action(actionId: number, fields: Partial<RuleAction> = {}): RuleAction {
  return {
    actionId,
    actionTypeId: 5,
    actionTypeName: "Refer",
    parameters: [parameter(actionId * 10, "Reason", "Synthetic referral")],
    ...fields,
  };
}

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 41,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [condition(ruleId * 100)],
    actions: [action(ruleId * 100)],
    ...fields,
  };
}

describe("ruleKey", () => {
  it("gives two equal rules under two insurers the same key", () => {
    const left = rule(1, { insurerId: 41 });
    const right = rule(2, { insurerId: 42, schemeId: 56, masterAccountId: 8 });
    expect(ruleKey(left)).toBe(ruleKey(right));
  });

  it("leaves out the order of conditions, actions, and parameters", () => {
    const a = rule(1, {
      conditions: [condition(10, { testValue: "A" }), condition(11, { testValue: "B" })],
      actions: [action(10), action(11, { actionTypeId: 6, actionTypeName: "Decline" })],
    });
    const b = rule(2, {
      conditions: [
        condition(21, { testValue: "B", parameters: [parameter(1, "FormulaOne", ""), parameter(2, "QuestionName", "SynthFlatRoof")] }),
        condition(20, { testValue: "A" }),
      ],
      actions: [action(21, { actionTypeId: 6, actionTypeName: "Decline" }), action(20)],
    });
    expect(ruleKey(a)).toBe(ruleKey(b));
  });

  it("leaves out the order of two parameters that both have a value", () => {
    const [name, column] = [parameter(1, "QuestionName", "SynthItems"), parameter(2, "ColumnName", "SynthValue")];
    const a = rule(1, { conditions: [condition(10, { parameters: [name, column] })] });
    const b = rule(2, { conditions: [condition(20, { parameters: [column, name] })] });
    expect(ruleKey(a)).toBe(ruleKey(b));
    expect(pairKey(a)).toBe(pairKey(b));
  });

  it("keeps two operators that Assist does not know apart", () => {
    const on = (id: number, text: string) => rule(id, { conditions: [condition(id * 100, { operator: { known: false, text } })] });
    expect(ruleKey(on(1, "98"))).not.toBe(ruleKey(on(2, "99")));
  });

  it("leaves out empty parameters", () => {
    const a = rule(1, { conditions: [condition(10, { parameters: [parameter(1, "QuestionName", "SynthFlatRoof")] })] });
    const b = rule(2, {
      conditions: [
        condition(20, {
          parameters: [parameter(2, "QuestionName", "SynthFlatRoof"), parameter(3, "FormulaOne", ""), parameter(4, "TestValueHidden", null)],
        }),
      ],
    });
    expect(ruleKey(a)).toBe(ruleKey(b));
  });

  it("differs when one parameter value differs", () => {
    const a = rule(1);
    const b = rule(2, { conditions: [condition(200, { parameters: [parameter(1, "QuestionName", "SynthWallType")] })] });
    expect(ruleKey(a)).not.toBe(ruleKey(b));
  });

  it("differs when the operator differs", () => {
    const a = rule(1);
    const b = rule(2, { conditions: [condition(200, { operator: { known: true, name: "Not_Equal_To" } })] });
    const c = rule(3, { conditions: [condition(300, { operator: { known: false, text: "99" } })] });
    expect(ruleKey(a)).not.toBe(ruleKey(b));
    expect(ruleKey(a)).not.toBe(ruleKey(c));
  });

  it("differs when the status, the record type, the test value, or an action differs", () => {
    const a = rule(1);
    expect(ruleKey(a)).not.toBe(ruleKey(rule(2, { caseRecordStatus: "Pending" })));
    expect(ruleKey(a)).not.toBe(ruleKey(rule(3, { caseRecordType: "Renewal" })));
    expect(ruleKey(a)).not.toBe(ruleKey(rule(4, { conditions: [condition(400, { testValue: "No" })] })));
    expect(ruleKey(a)).not.toBe(ruleKey(rule(5, { actions: [action(500, { parameters: [parameter(1, "Reason", "Other")] })] })));
  });

  it("leaves out the switch and the priority (reading RULE_MATCH)", () => {
    expect(ruleKey(rule(1))).toBe(ruleKey(rule(2, { enabled: false, priority: 99 })));
  });
});

describe("pairRules with equal sets", () => {
  it("returns empty lists for two equal sets", () => {
    const result = pairRules([rule(1)], [rule(2, { insurerId: 42 })]);
    expect(result.sameLeft.map((r) => r.ruleId)).toEqual([1]);
    expect(result.sameRight.map((r) => r.ruleId)).toEqual([2]);
    expect([result.pairs, result.leftOnly, result.rightOnly]).toEqual([[], [], []]);
  });
});

describe("switchedOnRulesOf and switchedOffCount", () => {
  it("reads the switched-on rules under one insurer and leaves out other insurers and switched-off rules", () => {
    const rules = [
      rule(1, { insurerId: 41 }),
      rule(2, { insurerId: 42 }),
      rule(3, { insurerId: 41, caseRecordStatus: "Pending" }),
      rule(4, { insurerId: 42, caseRecordStatus: "Pending", enabled: false }),
      rule(5, { insurerId: 0, caseRecordStatus: "On Cover" }),
    ];
    expect(switchedOnRulesOf(rules, 41).map((r) => r.ruleId)).toEqual([1, 3]);
    expect(switchedOnRulesOf(rules, 42).map((r) => r.ruleId)).toEqual([2]);
  });

  it("counts the switched-off rules under each insurer that a comparison leaves out", () => {
    const rules = [rule(1, { insurerId: 41, enabled: false }), rule(2, { insurerId: 41, enabled: false }), rule(3, { insurerId: 42 })];
    expect(switchedOffCount(rules, 41)).toBe(2);
    expect(switchedOffCount(rules, 42)).toBe(0);
  });
});

// The answer condition of a synthetic rule on one question, with one test value.
function answer(conditionId: number, question: string, testValue: string, fields: Partial<RuleCondition> = {}): RuleCondition {
  return condition(conditionId, { testValue, parameters: [parameter(conditionId * 10, "QuestionName", question)], ...fields });
}

describe("pairKey", () => {
  it("leaves out the values: the test value, the operator, and the action parameters", () => {
    const a = rule(1, { conditions: [answer(10, "SynthFlatRoof", "Yes")] });
    const b = rule(2, {
      conditions: [answer(20, "SynthFlatRoof", "No", { operator: { known: true, name: "Not_Equal_To" } })],
      actions: [action(20, { parameters: [parameter(1, "Reason", "Another synthetic reason")] })],
    });
    expect(pairKey(a)).toBe(pairKey(b));
    expect(ruleKey(a)).not.toBe(ruleKey(b));
  });

  // Core stores no order of the conditions and the actions.
  it("leaves out the order of the conditions and the actions, and the empty parameters", () => {
    const [roof, wall] = [answer(10, "SynthFlatRoof", "Yes"), answer(11, "SynthWallType", "Brick")];
    const [refer, decline] = [action(10), action(11, { actionTypeId: 6, actionTypeName: "Decline" })];
    expect(pairKey(rule(1, { conditions: [roof, wall], actions: [refer, decline] }))).toBe(pairKey(rule(2, { conditions: [wall, roof], actions: [decline, refer] })));
    const extra = (value: string | null) => rule(3, { conditions: [condition(30, { parameters: [parameter(1, "QuestionName", "SynthFlatRoof"), parameter(2, "FormulaOne", value)] })] });
    expect(pairKey(extra(""))).toBe(pairKey(extra(null)));
    expect(pairKey(extra(""))).toBe(pairKey(rule(4, { conditions: [condition(40, { parameters: [parameter(1, "QuestionName", "SynthFlatRoof")] })] })));
  });

  it("keeps the status, the record type, the condition types with their question, and the action types", () => {
    const a = rule(1);
    expect(pairKey(a)).not.toBe(pairKey(rule(2, { caseRecordStatus: "Pending" })));
    expect(pairKey(a)).not.toBe(pairKey(rule(3, { caseRecordType: "Renewal" })));
    expect(pairKey(a)).not.toBe(pairKey(rule(4, { conditions: [answer(40, "SynthWallType", "Yes")] })));
    expect(pairKey(a)).not.toBe(pairKey(rule(5, { actions: [action(50, { actionTypeId: 6, actionTypeName: "Decline" })] })));
    expect(pairKey(a)).not.toBe(pairKey(rule(6, { conditions: [answer(60, "SynthFlatRoof", "Yes"), answer(61, "SynthFlatRoof", "No")] })));
  });
});

describe("byRunOrder", () => {
  it("sorts by status in the display order, then by scope group, priority, and rule id", () => {
    const rules = [
      rule(1, { caseRecordStatus: "Pending" }),
      rule(2, { priority: 20 }),
      rule(3, { priority: 5, caseRecordType: "Renewal" }),
      rule(4, { priority: 5 }),
      rule(5, { caseRecordStatus: null }),
      rule(6, { priority: 5 }),
    ];
    expect([...rules].sort(byRunOrder).map((r) => r.ruleId)).toEqual([4, 6, 2, 3, 1, 5]);
  });
});

describe("byRunOrder, the last parts of the order", () => {
  it("uses the rule id when all else is equal, and puts no status after a status that Assist does not know", () => {
    expect([rule(9), rule(3), rule(6)].sort(byRunOrder).map((r) => r.ruleId)).toEqual([3, 6, 9]);
    const rules = [rule(1, { caseRecordStatus: null }), rule(2, { caseRecordStatus: "SynthStatus", priority: 90 })];
    expect([...rules].sort(byRunOrder).map((r) => r.ruleId)).toEqual([2, 1]);
    expect([...rules].reverse().sort(byRunOrder).map((r) => r.ruleId)).toEqual([2, 1]);
  });
});

describe("pairRules", () => {
  it("pairs two rules that differ in one value, and lists only that value", () => {
    const left = rule(1, { insurerId: 41, conditions: [answer(10, "SynthFlatRoof", "Yes"), answer(11, "SynthWallType", "Brick")] });
    const right = rule(2, { insurerId: 42, conditions: [answer(20, "SynthFlatRoof", "No"), answer(21, "SynthWallType", "Brick")] });
    const result = pairRules([left], [right]);
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0].left).toBe(left);
    expect(result.pairs[0].right).toBe(right);
    expect(result.pairs[0].differences).toEqual([{ kind: "condition", left: left.conditions[0], right: right.conditions[0] }]);
    expect(result.leftOnly).toEqual([]);
    expect(result.rightOnly).toEqual([]);
  });

  it("puts the two conditions of one question side by side when the conditions of two questions differ", () => {
    const on = (id: number, question: string, testValue: string) => condition(id, { testValue, parameters: [parameter(id * 10, "QuestionName", question)] });
    // The values sort in the opposite order to the questions on one side.
    const left = rule(1, { conditions: [condition(10), on(11, "SynthAlarm", "9"), on(12, "SynthBasement", "1")] });
    const right = rule(2, { insurerId: 42, conditions: [condition(20), on(21, "SynthAlarm", "1"), on(22, "SynthBasement", "9")] });
    const [pair] = pairRules([left], [right]).pairs;
    expect(pair.differences).toEqual([
      { kind: "condition", left: left.conditions[1], right: right.conditions[1] },
      { kind: "condition", left: left.conditions[2], right: right.conditions[2] },
    ]);
  });

  it("compares like with like when the two rules hold their conditions and actions in another order", () => {
    const say = (id: number, type: number, reason: string) => action(id, { actionTypeId: type, actionTypeName: `Synth ${type}`, parameters: [parameter(id * 10, "Reason", reason)] });
    const left = rule(1, {
      conditions: [answer(10, "SynthFloor", "Wood"), answer(11, "SynthAlarm", "Yes"), answer(12, "SynthBasement", "Yes")],
      actions: [say(11, 5, "A"), say(12, 6, "A")],
    });
    const right = rule(2, {
      insurerId: 42,
      conditions: [answer(22, "SynthBasement", "No"), answer(21, "SynthAlarm", "No"), answer(20, "SynthFloor", "Wood")],
      actions: [say(22, 6, "B"), say(21, 5, "B")],
    });
    const [pair] = pairRules([left], [right]).pairs;
    expect(pair.differences).toEqual([
      { kind: "condition", left: left.conditions[1], right: right.conditions[1] },
      { kind: "condition", left: left.conditions[2], right: right.conditions[0] },
      { kind: "action", left: left.actions[0], right: right.actions[1] },
      { kind: "action", left: left.actions[1], right: right.actions[0] },
    ]);
  });

  it("counts each copy of an equal action", () => {
    const say = (id: number, reason: string) => action(id, { parameters: [parameter(id * 10, "Reason", reason)] });
    const two = rule(1, { actions: [say(10, "A"), say(11, "A"), say(12, "B")] });
    const one = rule(2, { insurerId: 42, actions: [say(20, "A"), say(21, "B"), say(22, "B")] });
    expect(pairRules([two], [one]).pairs[0].differences).toEqual([{ kind: "action", left: two.actions[1], right: one.actions[2] }]);
    expect(pairRules([one], [two]).pairs[0].differences).toEqual([{ kind: "action", left: one.actions[2], right: two.actions[1] }]);
    const none = rule(3, { insurerId: 42, actions: [say(30, "C"), say(31, "C"), say(32, "B")] });
    expect(pairRules([two], [none]).pairs[0].differences).toHaveLength(2);
  });

  it("gives the equal rules and the pairs in run order, whatever the order of the lists", () => {
    const equal = (id: number, value: string, priority: number) => rule(id, { priority, conditions: [answer(id * 10, "SynthFlatRoof", value)] });
    const same = pairRules([equal(2, "B", 20), equal(1, "A", 10)], [equal(4, "B", 20), equal(3, "A", 10)]);
    expect([same.sameLeft, same.sameRight].map((list) => list.map((r) => r.ruleId))).toEqual([[1, 2], [3, 4]]);
    const differ = pairRules([equal(2, "B", 20), equal(1, "A", 10)], [equal(4, "D", 20), equal(3, "C", 10)]);
    expect(differ.pairs.map(({ left, right }) => [left.ruleId, right.ruleId])).toEqual([[1, 3], [2, 4]]);
  });

  it("lists an action that differs in a parameter value", () => {
    const left = rule(1, { insurerId: 41 });
    const right = rule(2, { insurerId: 42, actions: [action(20, { parameters: [parameter(1, "Reason", "Another synthetic reason")] })] });
    const [pair] = pairRules([left], [right]).pairs;
    expect(pair.differences).toEqual([{ kind: "action", left: left.actions[0], right: right.actions[0] }]);
  });

  it("matches the candidate with the most conditions in common, then the first in run order", () => {
    const left = rule(1, { conditions: [answer(10, "SynthFlatRoof", "Yes"), answer(11, "SynthWallType", "Brick"), answer(12, "SynthFloor", "Wood")] });
    const fewer = rule(2, { priority: 1, conditions: [answer(20, "SynthFlatRoof", "No"), answer(21, "SynthWallType", "Stone"), answer(22, "SynthFloor", "Wood")] });
    const more = rule(3, { priority: 9, conditions: [answer(30, "SynthFlatRoof", "No"), answer(31, "SynthWallType", "Brick"), answer(32, "SynthFloor", "Wood")] });
    expect(pairRules([left], [fewer, more]).pairs[0].right).toBe(more);
    const later = rule(4, { priority: 9, conditions: [answer(40, "SynthFlatRoof", "No"), answer(41, "SynthWallType", "Stone"), answer(42, "SynthFloor", "Wood")] });
    expect(pairRules([left], [later, fewer]).pairs[0].right).toBe(fewer);
  });

  it("keeps two Formula rules on different formulas apart: the formula is the subject", () => {
    const formula = (id: number, source: string): RuleCondition =>
      condition(id, { conditionTypeId: 9, conditionTypeName: "Formula", testValue: "True", parameters: [parameter(id * 10, "FormulaOne", source)] });
    const a = rule(1, { insurerId: 41, conditions: [formula(10, "[SynthA] > 1")] });
    const b = rule(2, { insurerId: 42, conditions: [formula(20, "[SynthB] = 'x'")] });
    expect(pairKey(a)).not.toBe(pairKey(b));
    const result = pairRules([a], [b]);
    expect(result.pairs).toEqual([]);
    expect(result.leftOnly).toEqual([a]);
    expect(result.rightOnly).toEqual([b]);
  });

  it("needs at least one condition in common for a rule with two or more conditions", () => {
    const a = rule(1, { conditions: [answer(10, "SynthFlatRoof", "Yes"), answer(11, "SynthWallType", "Brick")] });
    const b = rule(2, { conditions: [answer(20, "SynthFlatRoof", "No"), answer(21, "SynthWallType", "Stone")] });
    const result = pairRules([a], [b]);
    expect(result.pairs).toEqual([]);
    expect(result.leftOnly).toEqual([a]);
  });

  it("pairs 500 rules with 500 candidates of one pair key in a sane time", () => {
    const left: Rule[] = [];
    const right: Rule[] = [];
    for (let i = 0; i < 500; i += 1) {
      left.push(rule(1000 + i, { insurerId: 41, conditions: [answer(i * 4 + 1, "SynthFlatRoof", `L${i}`), answer(i * 4 + 2, "SynthWallType", "Brick")] }));
      right.push(rule(3000 + i, { insurerId: 42, conditions: [answer(i * 4 + 3, "SynthFlatRoof", `R${i}`), answer(i * 4 + 4, "SynthWallType", "Brick")] }));
    }
    const start = cpuTimer();
    const result = pairRules(left, right);
    expect(start()).toBeLessThan(1000);
    expect(result.pairs).toHaveLength(500);
  });

  it("puts a rule in at most one pair", () => {
    const a = rule(1, { conditions: [answer(10, "SynthFlatRoof", "Yes")] });
    const b = rule(2, { conditions: [answer(20, "SynthFlatRoof", "Maybe")] });
    const c = rule(3, { conditions: [answer(30, "SynthFlatRoof", "No")] });
    const result = pairRules([a, b], [c]);
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0].left).toBe(a);
    expect(result.leftOnly).toEqual([b]);
  });

  it("keeps a rule with no candidate as only on its side, and matches equal rules as the same", () => {
    const same = rule(1, { insurerId: 41 });
    const sameTwin = rule(2, { insurerId: 42 });
    const leftOnly = rule(3, { insurerId: 41, caseRecordStatus: "Pending" });
    const rightOnly = rule(4, { insurerId: 42, conditions: [answer(40, "SynthWallType", "Brick")] });
    const result = pairRules([same, leftOnly], [rightOnly, sameTwin]);
    expect(result.sameLeft).toEqual([same]);
    expect(result.sameRight).toEqual([sameTwin]);
    expect(result.pairs).toEqual([]);
    expect(result.leftOnly).toEqual([leftOnly]);
    expect(result.rightOnly).toEqual([rightOnly]);
  });

  it("gives counts that add up to the rules of each side", () => {
    const left: Rule[] = [];
    const right: Rule[] = [];
    for (let i = 0; i < 40; i += 1) {
      left.push(rule(1000 + i, { insurerId: 41, priority: i % 7, conditions: [answer(i * 3 + 1, `SynthQ${i % 9}`, String(i % 4))] }));
      right.push(rule(2000 + i, { insurerId: 42, priority: i % 5, conditions: [answer(i * 3 + 2, `SynthQ${i % 11}`, String(i % 3))] }));
    }
    const result = pairRules(left, right);
    expect(result.sameLeft.length + result.pairs.length + result.leftOnly.length).toBe(left.length);
    expect(result.sameRight.length + result.pairs.length + result.rightOnly.length).toBe(right.length);
  });
});
