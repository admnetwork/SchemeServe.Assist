import type { Rule, RuleAction, RuleCondition } from "../../rules/types";

// Synthetic rules for the rule check tests. No value comes from inputs/.
// Insurer 0 is any insurer. Insurer ids 41 and 42 are synthetic named insurers.

export const MUTUAL = 41;
export const RE = 42;

export function getAnswer(question: string, testValue: string, conditionId = 1): RuleCondition {
  return {
    conditionId,
    conditionTypeId: 902,
    conditionTypeName: "Get Answer",
    operator: { known: true, name: "Equal_To" },
    testValue,
    parameters: [
      { parameterValueId: conditionId * 10, name: "QuestionName", value: question },
      { parameterValueId: conditionId * 10 + 1, name: "ColumnName", value: "" },
    ],
  };
}

export function refer(reason: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: 6,
    actionTypeName: "Refer",
    parameters: [{ parameterValueId: actionId * 10, name: "Reason", value: reason }],
  };
}

export function include(identifier: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: 3,
    actionTypeName: "Include Endorsement",
    parameters: [{ parameterValueId: actionId * 10, name: "EndorsementValue", value: identifier }],
  };
}

export function remove(identifier: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: 70,
    actionTypeName: "Remove Endorsement",
    parameters: [{ parameterValueId: actionId * 10, name: "EndorsementValue", value: identifier }],
  };
}

export function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 900,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 1,
    conditions: [getAnswer("SYN_Trade", "Yes")],
    actions: [refer("Synthetic reason")],
    ...fields,
  };
}
