// The match of two rules, and the comparison of two sets of rules. All of it is code, with no model.
// See READINGS: RULE_MATCH, RULE_PAIR, and COMPARE_READS_ON_RULES in readings.ts.
import { scopeGroup } from "./run-order";
import { compareStatus } from "./status-groups";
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

// The parameters that name what a condition reads: the question, and the column of a table. The other parameters
// and the operator and test value are values. The subjects of words.ts read the same names.
const SUBJECT_PARAMETERS: readonly string[] = ["QuestionName", "ColumnName", "ColumnIndex"];

function subjectKey(condition: RuleCondition): string {
  const subject = condition.parameters
    .filter((parameter) => parameter.name !== null && SUBJECT_PARAMETERS.includes(parameter.name) && parameter.value !== null && parameter.value !== "")
    .map((parameter) => JSON.stringify([parameter.name, parameter.value]))
    .sort();
  return JSON.stringify([condition.conditionTypeId, condition.conditionTypeName, subject]);
}

function actionTypeKey(action: RuleAction): string {
  return JSON.stringify([action.actionTypeId, action.actionTypeName]);
}

// Reading RULE_PAIR: the status, the record type, the sorted condition types with their question or column, and the
// sorted action types. It has no value: no operator, no test value, and no other parameter.
export function pairKey(rule: Rule): string {
  return JSON.stringify([rule.caseRecordStatus, rule.caseRecordType, rule.conditions.map(subjectKey).sort(), rule.actions.map(actionTypeKey).sort()]);
}

// By status in the display order, with a null status last, then in run order: scope group, priority, and rule id.
export function byRunOrder(a: Rule, b: Rule): number {
  if (a.caseRecordStatus !== b.caseRecordStatus) {
    if (a.caseRecordStatus === null) return 1;
    if (b.caseRecordStatus === null) return -1;
    const status = compareStatus(a.caseRecordStatus, b.caseRecordStatus);
    if (status !== 0) return status;
  }
  return scopeGroup(a) - scopeGroup(b) || a.priority - b.priority || a.ruleId - b.ruleId;
}

// One condition or one action of a pair that differs in a value. Both sides have the same type and subject.
export type RuleDifference = { kind: "condition"; left: RuleCondition; right: RuleCondition } | { kind: "action"; left: RuleAction; right: RuleAction };

export type RulePair = { left: Rule; right: Rule; differences: RuleDifference[] };

export type RulePairing = {
  // The rules with an equal rule on the other side (reading RULE_MATCH), in run order.
  sameLeft: Rule[];
  sameRight: Rule[];
  // The pairs that differ in a value, in the run order of the left rule.
  pairs: RulePair[];
  // The rules with no equal rule and no pair on the other side, in run order.
  leftOnly: Rule[];
  rightOnly: Rule[];
};

// The items of both lists whose key has no equal item on the other side. Equal keys match one to one.
function unmatched<T>(left: readonly T[], right: readonly T[], key: (item: T) => string): [T[], T[]] {
  const rest = new Map<string, T[]>();
  for (const item of right) {
    const k = key(item);
    rest.set(k, [...(rest.get(k) ?? []), item]);
  }
  const leftRest: T[] = [];
  for (const item of left) {
    const items = rest.get(key(item));
    if (items && items.length > 0) items.shift();
    else leftRest.push(item);
  }
  return [leftRest, [...rest.values()].flat()];
}

// The number of conditions of a that have an equal condition in b, one to one.
function conditionsInCommon(a: Rule, b: Rule): number {
  return a.conditions.length - unmatched(a.conditions, b.conditions, conditionKey)[0].length;
}

// The parts of two rules with one pair key that differ. The parts of one type and subject pair in key order.
function differences(left: Rule, right: Rule): RuleDifference[] {
  const out: RuleDifference[] = [];
  const [leftConditions, rightConditions] = unmatched(left.conditions, right.conditions, conditionKey);
  const bySubject = (items: RuleCondition[]) => [...items].sort((a, b) => cmp(subjectKey(a) + conditionKey(a), subjectKey(b) + conditionKey(b)));
  const rc = bySubject(rightConditions);
  bySubject(leftConditions).forEach((condition, index) => {
    if (rc[index]) out.push({ kind: "condition", left: condition, right: rc[index] });
  });
  const [leftActions, rightActions] = unmatched(left.actions, right.actions, actionKey);
  const byType = (items: RuleAction[]) => [...items].sort((a, b) => cmp(actionTypeKey(a) + actionKey(a), actionTypeKey(b) + actionKey(b)));
  const ra = byType(rightActions);
  byType(leftActions).forEach((action, index) => {
    if (ra[index]) out.push({ kind: "action", left: action, right: ra[index] });
  });
  return out;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Reading RULE_PAIR. First the equal rules match (reading RULE_MATCH). Then each other left rule, in run order, takes
// the free right rule with the same pair key and the most conditions in common, then the first in run order. Each
// rule is in at most one pair. A rule with no free candidate is only on its side.
export function pairRules(left: readonly Rule[], right: readonly Rule[]): RulePairing {
  const leftKeys = new Set(left.map(ruleKey));
  const rightKeys = new Set(right.map(ruleKey));
  const sameLeft = left.filter((rule) => rightKeys.has(ruleKey(rule))).sort(byRunOrder);
  const sameRight = right.filter((rule) => leftKeys.has(ruleKey(rule))).sort(byRunOrder);
  const leftRest = left.filter((rule) => !rightKeys.has(ruleKey(rule))).sort(byRunOrder);
  const rightRest = right.filter((rule) => !leftKeys.has(ruleKey(rule))).sort(byRunOrder);
  const candidates = new Map<string, Rule[]>();
  for (const rule of rightRest) {
    const key = pairKey(rule);
    const list = candidates.get(key);
    if (list) list.push(rule);
    else candidates.set(key, [rule]);
  }
  const paired = new Set<Rule>();
  const pairs: RulePair[] = [];
  const leftOnly: Rule[] = [];
  for (const rule of leftRest) {
    let best: Rule | null = null;
    let bestCount = -1;
    for (const candidate of candidates.get(pairKey(rule)) ?? []) {
      if (paired.has(candidate)) continue;
      const count = conditionsInCommon(rule, candidate);
      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    }
    if (best === null) {
      leftOnly.push(rule);
      continue;
    }
    paired.add(best);
    pairs.push({ left: rule, right: best, differences: differences(rule, best) });
  }
  return { sameLeft, sameRight, pairs, leftOnly, rightOnly: rightRest.filter((rule) => !paired.has(rule)) };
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
