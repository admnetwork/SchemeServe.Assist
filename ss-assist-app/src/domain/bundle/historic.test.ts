import { describe, expect, it } from "vitest";
import type { Rule, RuleParameter } from "../rules/types";
import { DEFAULT_HISTORIC_CUT, HISTORIC_SIGNALS, HISTORIC_TEXT, historicLeftOut, ruleQuestionNames, ruleSignal } from "./historic";

// Slice 7 Task 5a: historic items. Synthetic data only.

let nextId = 1;
function parameter(name: string, value: string | null): RuleParameter {
  return { parameterValueId: nextId++, name, value };
}

function rule(extra: Partial<Rule> = {}): Rule {
  return {
    ruleId: 4001,
    schemeId: 15,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [
      { conditionId: 1, conditionTypeId: 4, conditionTypeName: "Get Answer", operator: { known: true, name: "Equal_To" }, testValue: "Yes", parameters: [parameter("QuestionName", "SynthQ1")] },
    ],
    actions: [{ actionId: 2, actionTypeId: 6, actionTypeName: "Refer", parameters: [parameter("Reason", "Synthetic"), parameter("QuestionName2", "SynthQ2")] }],
    ...extra,
  };
}

const ON_SCHEME = new Set([5]);
const NAMES = new Set(["SynthQ1", "SynthQ2"]);

describe("ruleQuestionNames", () => {
  it("gives each non-empty QuestionName value of the conditions and the actions, once each", () => {
    const named = rule({
      actions: [{ actionId: 2, actionTypeId: 6, actionTypeName: "Refer", parameters: [parameter("QuestionName1", "SynthQ1"), parameter("QuestionName5", ""), parameter("QuestionNameX", "Other")] }],
    });
    expect(ruleQuestionNames(named)).toEqual(["SynthQ1"]);
  });
});

describe("ruleSignal", () => {
  it("gives no signal for an enabled rule of the scheme that names questions of the set", () => {
    expect(ruleSignal(rule(), ON_SCHEME, NAMES)).toBeUndefined();
    expect(ruleSignal(rule({ insurerId: 5 }), ON_SCHEME, NAMES)).toBeUndefined();
  });

  it("gives other-insurer for a rule of an insurer that is not on the scheme", () => {
    expect(ruleSignal(rule({ insurerId: 9 }), ON_SCHEME, NAMES)).toBe("other-insurer");
  });

  it("gives disabled for a disabled rule", () => {
    expect(ruleSignal(rule({ enabled: false }), ON_SCHEME, NAMES)).toBe("disabled");
  });

  it("gives missing-question for a rule that names a question that is not in the set", () => {
    const missing = rule({ conditions: [{ ...rule().conditions[0], parameters: [parameter("QuestionName", "GoneQ")] }] });
    expect(ruleSignal(missing, ON_SCHEME, NAMES)).toBe("missing-question");
  });

  it("gives no missing-question signal when the set names are not known", () => {
    const missing = rule({ conditions: [{ ...rule().conditions[0], parameters: [parameter("QuestionName", "GoneQ")] }] });
    expect(ruleSignal(missing, ON_SCHEME, undefined)).toBeUndefined();
  });

  it("gives the first signal in the order of the table when more than one applies", () => {
    const all = rule({ insurerId: 9, enabled: false, conditions: [{ ...rule().conditions[0], parameters: [parameter("QuestionName", "GoneQ")] }] });
    expect(ruleSignal(all, ON_SCHEME, NAMES)).toBe("other-insurer");
    expect(ruleSignal({ ...all, insurerId: 5 }, ON_SCHEME, NAMES)).toBe("disabled");
  });
});

describe("historicLeftOut", () => {
  it("leaves out every default group, apart from missing-question, and nothing that the person put back", () => {
    expect(DEFAULT_HISTORIC_CUT.leftOut).toEqual(["other-insurer", "disabled", "other-insurer-endorsement", "other-insurer-template"]);
    const leftOut = historicLeftOut(DEFAULT_HISTORIC_CUT);
    expect(leftOut("rule", 4001, "other-insurer")).toBe(true);
    expect(leftOut("rule", 4001, "missing-question")).toBe(false);
    expect(leftOut("rule", 4001, undefined)).toBe(false);
    const putBack = historicLeftOut({ ...DEFAULT_HISTORIC_CUT, kept: [{ kind: "rule", sourceId: 4001 }] });
    expect(putBack("rule", 4001, "other-insurer")).toBe(false);
    expect(putBack("rule", 4002, "other-insurer")).toBe(true);
  });

  it("has fixed text for each signal", () => {
    expect(HISTORIC_SIGNALS).toEqual(["other-insurer", "disabled", "missing-question", "other-insurer-endorsement", "other-insurer-template"]);
    expect(HISTORIC_TEXT).toEqual({
      "other-insurer": "Historic: the rule is under an insurer that is not on the scheme.",
      disabled: "Historic: the rule is disabled.",
      "missing-question": "Historic: the rule names a question that is not in the question set.",
      "other-insurer-endorsement": "Historic: the endorsement is under an insurer that is not on the scheme, and no rule of the bundle names it.",
      "other-insurer-template": "Historic: the template is under an insurer that is not on the scheme, and no item of the bundle names it.",
    });
  });
});
