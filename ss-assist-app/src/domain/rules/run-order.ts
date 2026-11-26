// The run order of the rules at one status. See READINGS: SCOPE_GROUPS, PRIORITY_IN_GROUP,
// ANY_INSURER, ANY_RECORD_TYPE, NULL_RECORD_TYPE, and TIES in readings.ts.
import type { Rule } from "./types";

export type ScopeGroup = 1 | 2 | 3 | 4;

export type RuleInRunOrder = {
  rule: Rule;
  // The run position at the status, from 1.
  position: number;
  group: ScopeGroup;
  // The ids of the other rules in the same group with the same priority, from low to high. Empty when no tie.
  tieWith: number[];
};

// Reading ANY_INSURER: insurerId 0 is any insurer.
export function isAnyInsurer(rule: Rule): boolean {
  return rule.insurerId === 0;
}

// Reading ANY_RECORD_TYPE: "All", with its exact case, is any record type.
// Reading NULL_RECORD_TYPE: null is not "All".
export function isAnyRecordType(rule: Rule): boolean {
  return rule.caseRecordType === "All";
}

// Reading SCOPE_GROUPS.
export function scopeGroup(rule: Rule): ScopeGroup {
  const namedInsurer = !isAnyInsurer(rule);
  const namedType = !isAnyRecordType(rule);
  if (namedInsurer) return namedType ? 4 : 3;
  return namedType ? 2 : 1;
}

// The rules of the status in run order: by scope group, then by priority (PRIORITY_IN_GROUP),
// then by rule id (TIES). A rule with a null status matches no status.
// The caller chooses the rules. For example, it gives only the switched-on rules for a rule test.
export function rulesInRunOrder(rules: readonly Rule[], status: string): RuleInRunOrder[] {
  const ordered = rules
    .filter((rule) => rule.caseRecordStatus === status)
    .map((rule) => ({ rule, group: scopeGroup(rule) }))
    .sort((a, b) => a.group - b.group || a.rule.priority - b.rule.priority || a.rule.ruleId - b.rule.ruleId);

  return ordered.map(({ rule, group }, index) => ({
    rule,
    position: index + 1,
    group,
    tieWith: ordered
      .filter((other) => other.group === group && other.rule.priority === rule.priority && other.rule !== rule)
      .map((other) => other.rule.ruleId),
  }));
}
