// The run order of the rules at one status. See READINGS: SCOPE_GROUPS, PRIORITY_IN_GROUP, ANY_INSURER,
// ANY_RECORD_TYPE, EXACT_CASE_SELECTORS, NULL_RECORD_TYPE, NULL_STATUS, and TIES in readings.ts.
import type { Rule } from "./types";

export type ScopeGroup = 1 | 2 | 3 | 4;

export type RuleInRunOrder = {
  rule: Rule;
  // The run position at the status, from 1. It counts only the rules that run.
  // It is null when the rule does not run.
  position: number | null;
  group: ScopeGroup;
  // The ids of the other rules that run in the same group with the same priority, from low to high.
  // It is empty when the rule has no tie, or when the rule does not run.
  tieWith: number[];
};

export type RunOrderOptions = {
  // Tells which rules run. The default is every rule. For example, pass (rule) => rule.enabled.
  runs?: (rule: Rule) => boolean;
};

// Reading ANY_INSURER: insurerId 0 is any insurer.
export function isAnyInsurer(rule: Rule): boolean {
  return rule.insurerId === 0;
}

// Reading ANY_RECORD_TYPE: "All" is any record type.
// Reading EXACT_CASE_SELECTORS: the comparison uses the exact case.
// Reading NULL_RECORD_TYPE: null is not "All".
export function isAnyRecordType(rule: Rule): boolean {
  return rule.caseRecordType === "All";
}

// Reading OVERLAPPING_SCOPES: some case can get both rules. Any insurer overlaps every insurer, and All overlaps
// every record type. The status is not part of the scope.
export function scopesOverlap(a: Rule, b: Rule): boolean {
  const insurer = isAnyInsurer(a) || isAnyInsurer(b) || a.insurerId === b.insurerId;
  const recordType = isAnyRecordType(a) || isAnyRecordType(b) || a.caseRecordType === b.caseRecordType;
  return insurer && recordType;
}

// Reading SCOPE_GROUPS.
export function scopeGroup(rule: Rule): ScopeGroup {
  const namedInsurer = !isAnyInsurer(rule);
  const namedType = !isAnyRecordType(rule);
  if (namedInsurer) return namedType ? 4 : 3;
  return namedType ? 2 : 1;
}

// The rules of the status in run order: by scope group, then by priority (PRIORITY_IN_GROUP),
// then by rule id (TIES). The status comparison uses the exact case (EXACT_CASE_SELECTORS).
// A rule with a null status matches no status (NULL_STATUS).
// A rule that does not run keeps its sort place, with no position and no tie mark.
export function rulesInRunOrder(
  rules: readonly Rule[],
  status: string,
  options: RunOrderOptions = {},
): RuleInRunOrder[] {
  const runs = options.runs ?? (() => true);
  const ordered = rules
    .filter((rule) => rule.caseRecordStatus === status)
    .map((rule) => ({ rule, group: scopeGroup(rule), running: runs(rule) }))
    .sort((a, b) => a.group - b.group || a.rule.priority - b.rule.priority || a.rule.ruleId - b.rule.ruleId);

  // The ids of the rules that run, keyed by group and priority, in run order.
  const byGroupAndPriority = new Map<string, number[]>();
  for (const { rule, group, running } of ordered) {
    if (!running) continue;
    const key = `${group}|${rule.priority}`;
    const ids = byGroupAndPriority.get(key);
    if (ids) ids.push(rule.ruleId);
    else byGroupAndPriority.set(key, [rule.ruleId]);
  }

  let position = 0;
  return ordered.map(({ rule, group, running }) => {
    if (!running) return { rule, position: null, group, tieWith: [] };
    position += 1;
    const ids = byGroupAndPriority.get(`${group}|${rule.priority}`) ?? [];
    return { rule, position, group, tieWith: ids.filter((id) => id !== rule.ruleId) };
  });
}
