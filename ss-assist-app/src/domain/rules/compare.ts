// The match of two rules, and the comparison of two sets of rules. All of it is code, with no model.
// See READINGS: RULE_MATCH and COMPARE_READS_ON_RULES in readings.ts.
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "./types";

// The non-empty parameters as sorted [name, value] texts. A type stores empty rows for the parameters that it does
// not use (query D1), so null and "" are left out.
function parametersKey(parameters: readonly RuleParameter[]): string[] {
  return parameters
    .filter((parameter) => parameter.value !== null && parameter.value !== "")
    .map((parameter) => JSON.stringify([parameter.name, parameter.value]))
    .sort();
}

function conditionKey(condition: RuleCondition): string {
  const operator = condition.operator.known ? condition.operator.name : condition.operator.text;
  return JSON.stringify([condition.conditionTypeId, condition.conditionTypeName, operator, condition.testValue, parametersKey(condition.parameters)]);
}

function actionKey(action: RuleAction): string {
  return JSON.stringify([action.actionTypeId, action.actionTypeName, parametersKey(action.parameters)]);
}

// Reading RULE_MATCH: a stable text of the status, the record type, and the sorted conditions and actions with
// their non-empty parameters. It leaves out the insurer, the scheme, the account, the switch, the priority, and
// every id. Core stores no order of conditions, actions, or parameters, so the key sorts them.
export function ruleKey(rule: Rule): string {
  return JSON.stringify([
    rule.caseRecordStatus,
    rule.caseRecordType,
    rule.conditions.map(conditionKey).sort(),
    rule.actions.map(actionKey).sort(),
  ]);
}

export type RuleSetComparison = {
  // The rules on the left with no equal key on the right, in the input order.
  leftOnly: Rule[];
  // The rules on the right with no equal key on the left, in the input order.
  rightOnly: Rule[];
};

// The rules on each side with no equal key on the other side. Two equal rules on one side both match one equal rule
// on the other side.
export function compareRuleSets(left: readonly Rule[], right: readonly Rule[]): RuleSetComparison {
  const leftKeys = new Set(left.map(ruleKey));
  const rightKeys = new Set(right.map(ruleKey));
  return {
    leftOnly: left.filter((rule) => !rightKeys.has(ruleKey(rule))),
    rightOnly: right.filter((rule) => !leftKeys.has(ruleKey(rule))),
  };
}

// Reading COMPARE_READS_ON_RULES: the switched-on rules under one insurer id. Rules under any insurer (0) are on
// neither side unless the id is 0.
export function switchedOnRulesOf(rules: readonly Rule[], insurerId: number): Rule[] {
  return rules.filter((rule) => rule.enabled && rule.insurerId === insurerId);
}

// The number of switched-off rules under one insurer id. A comparison leaves them out, and the view shows the count.
export function switchedOffCount(rules: readonly Rule[], insurerId: number): number {
  return rules.filter((rule) => !rule.enabled && rule.insurerId === insurerId).length;
}

export type InsurerComparison = RuleSetComparison & {
  // The number of switched-off rules under each insurer that the comparison leaves out.
  leftSwitchedOff: number;
  rightSwitchedOff: number;
};

// The switched-on rules of one insurer with no equal switched-on rule under the other insurer.
export function compareInsurers(rules: readonly Rule[], left: number, right: number): InsurerComparison {
  return {
    ...compareRuleSets(switchedOnRulesOf(rules, left), switchedOnRulesOf(rules, right)),
    leftSwitchedOff: switchedOffCount(rules, left),
    rightSwitchedOff: switchedOffCount(rules, right),
  };
}
