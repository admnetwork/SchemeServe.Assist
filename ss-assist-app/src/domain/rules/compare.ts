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

// The parameters that name what a condition reads: the question, the column of a table, or the formula. The other
// parameters and the operator and test value are values. The subjects and the Formula template of words.ts read
// the same names.
const SUBJECT_PARAMETERS: readonly string[] = ["QuestionName", "ColumnName", "ColumnIndex", "FormulaOne"];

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

// Reading RULE_PAIR: the status, the record type, the sorted condition types with their question, column, or formula, and the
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

// The number of conditions in common, one to one. Each argument is the condition keys of one rule, by count.
function conditionsInCommon(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  let count = 0;
  for (const [key, n] of a) count += Math.min(n, b.get(key) ?? 0);
  return count;
}

function conditionCounts(rule: Rule): Map<string, number> {
  const counts = new Map<string, number>();
  for (const condition of rule.conditions) {
    const key = conditionKey(condition);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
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
// the free right rule with the same pair key and the most conditions in common, then the first in run order. A rule
// with two or more conditions needs at least one condition in common. Each rule is in at most one pair. A rule with
// no free candidate is only on its side. The choice is greedy in run order, so it is not symmetric.
export function pairRules(left: readonly Rule[], right: readonly Rule[]): RulePairing {
  const keys = new Map<Rule, string>();
  for (const rule of [...left, ...right]) keys.set(rule, ruleKey(rule));
  const key = (rule: Rule) => keys.get(rule) as string;
  const leftKeys = new Set(left.map(key));
  const rightKeys = new Set(right.map(key));
  const sameLeft = left.filter((rule) => rightKeys.has(key(rule))).sort(byRunOrder);
  const sameRight = right.filter((rule) => leftKeys.has(key(rule))).sort(byRunOrder);
  const leftRest = left.filter((rule) => !rightKeys.has(key(rule))).sort(byRunOrder);
  const rightRest = right.filter((rule) => !leftKeys.has(key(rule))).sort(byRunOrder);
  const counts = new Map<Rule, Map<string, number>>();
  for (const rule of [...leftRest, ...rightRest]) counts.set(rule, conditionCounts(rule));
  const candidates = new Map<string, Rule[]>();
  for (const rule of rightRest) {
    const k = pairKey(rule);
    const list = candidates.get(k);
    if (list) list.push(rule);
    else candidates.set(k, [rule]);
  }
  const paired = new Set<Rule>();
  const pairs: RulePair[] = [];
  const leftOnly: Rule[] = [];
  for (const rule of leftRest) {
    // A rule with one condition pairs on the subject alone, so it can differ in its only value.
    let best: Rule | null = null;
    let bestCount = rule.conditions.length >= 2 ? 0 : -1;
    const own = counts.get(rule) as Map<string, number>;
    for (const candidate of candidates.get(pairKey(rule)) ?? []) {
      if (paired.has(candidate)) continue;
      const count = conditionsInCommon(own, counts.get(candidate) as Map<string, number>);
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

// Reading COMPARE_READS_ON_RULES: the switched-on rules under one insurer id. Rules under any insurer (0) are on
// neither side unless the id is 0.
export function switchedOnRulesOf(rules: readonly Rule[], insurerId: number): Rule[] {
  return rules.filter((rule) => rule.enabled && rule.insurerId === insurerId);
}

// The number of switched-off rules under one insurer id. A comparison leaves them out, and the view shows the count.
export function switchedOffCount(rules: readonly Rule[], insurerId: number): number {
  return rules.filter((rule) => !rule.enabled && rule.insurerId === insurerId).length;
}
