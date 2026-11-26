import { describe, expect, it } from "vitest";
import { compareInsurers, compareRuleSets, ruleKey } from "./compare";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "./types";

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

describe("compareRuleSets", () => {
  it("returns the rules on each side with no equal key on the other side", () => {
    const shared = rule(1, { insurerId: 41 });
    const sharedTwin = rule(2, { insurerId: 42 });
    const leftOnly = rule(3, { insurerId: 41, caseRecordStatus: "Pending" });
    const rightOnly = rule(4, { insurerId: 42, conditions: [condition(400, { testValue: "No" })] });
    const result = compareRuleSets([shared, leftOnly], [sharedTwin, rightOnly]);
    expect(result.leftOnly).toEqual([leftOnly]);
    expect(result.rightOnly).toEqual([rightOnly]);
  });

  it("returns empty lists for two equal sets", () => {
    expect(compareRuleSets([rule(1)], [rule(2, { insurerId: 42 })])).toEqual({ leftOnly: [], rightOnly: [] });
  });
});

describe("compareInsurers", () => {
  it("compares the switched-on rules under two insurers and leaves out other insurers and switched-off rules", () => {
    const rules = [
      rule(1, { insurerId: 41 }),
      rule(2, { insurerId: 42 }),
      rule(3, { insurerId: 41, caseRecordStatus: "Pending" }),
      rule(4, { insurerId: 42, caseRecordStatus: "Pending", enabled: false }),
      rule(5, { insurerId: 0, caseRecordStatus: "On Cover" }),
      rule(6, { insurerId: 43, caseRecordStatus: "NTU" }),
    ];
    const result = compareInsurers(rules, 41, 42);
    expect(result.leftOnly.map((r) => r.ruleId)).toEqual([3]);
    expect(result.rightOnly.map((r) => r.ruleId)).toEqual([]);
  });

  it("counts the switched-off rules under each insurer that the comparison leaves out", () => {
    const rules = [rule(1, { insurerId: 41, enabled: false }), rule(2, { insurerId: 41, enabled: false }), rule(3, { insurerId: 42 })];
    const result = compareInsurers(rules, 41, 42);
    expect(result.leftSwitchedOff).toBe(2);
    expect(result.rightSwitchedOff).toBe(0);
  });
});
