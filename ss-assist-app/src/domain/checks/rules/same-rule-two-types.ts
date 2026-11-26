import type { Rule, RuleCondition, RuleAction, RuleParameter } from "../../rules/types";
import { joinWords, ruleFailed, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Underwriter convention, from the session of 2026-11-23: a rule that applies to two record types is one rule
// under All, with a formula on the record type. Two copies under two named record types must be kept the same by hand.
//
// The check groups the switched-on rules under a named record type by a key: the scheme, the insurer, the status,
// and the conditions and actions. The record type is not in the key. A group with two or more record types fails.
// - Core stores no order of conditions, actions, or parameters, so the key sorts them.
// - The key leaves out the condition, action, and parameter ids, and each parameter with an empty value.
//   A type stores empty rows for the parameters that it does not use (query D1).
// - A rule under All, or with a null record type, is not under a named record type (reading NULL_RECORD_TYPE).

const CONVENTION = "The convention is one rule under All, with a formula on the record type.";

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

function bodyKey(rule: Rule): string {
  return JSON.stringify([
    rule.schemeId,
    rule.insurerId,
    rule.caseRecordStatus,
    rule.conditions.map(conditionKey).sort(),
    rule.actions.map(actionKey).sort(),
  ]);
}

function finding(subject: Rule, others: readonly Rule[]): RuleFinding {
  const named = others.map((other) => `rule ${other.ruleId} under ${other.caseRecordType}`);
  return {
    target: String(subject.ruleId),
    ruleIds: [subject.ruleId, ...others.map((other) => other.ruleId)],
    message: `Rule ${subject.ruleId} under ${subject.caseRecordType} has the same insurer, status, conditions, and actions as ${joinWords(named)}. ${CONVENTION}`,
  };
}

export const sameRuleTwoTypes: RuleCheck = {
  id: "same-rule-two-types",
  title: "The same rule under two record types",
  source: `Underwriter convention: one rule under All, with a formula on the record type. Session of 2026-11-23.`,
  run: ({ rules }) => {
    const groups = new Map<string, Rule[]>();
    for (const rule of rulesThatRun(rules)) {
      if (rule.caseRecordType === null || rule.caseRecordType === "All") continue;
      const key = bodyKey(rule);
      const group = groups.get(key);
      if (group) group.push(rule);
      else groups.set(key, [rule]);
    }
    const findings: RuleFinding[] = [];
    for (const group of groups.values()) {
      if (new Set(group.map((rule) => rule.caseRecordType)).size < 2) continue;
      const ordered = [...group].sort((a, b) => a.ruleId - b.ruleId);
      for (const subject of ordered) {
        const others = ordered.filter((other) => other.caseRecordType !== subject.caseRecordType);
        findings.push(finding(subject, others));
      }
    }
    findings.sort((a, b) => a.ruleIds[0] - b.ruleIds[0]);
    return ruleFailed(findings);
  },
};
