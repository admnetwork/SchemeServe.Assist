// The rules of a scheme grouped by status, with the four scope groups in run order inside each status.
// The rules view shows this grouping by default.
import { rulesInRunOrder, type RuleInRunOrder, type ScopeGroup } from "./run-order";
import type { Rule } from "./types";

// The order of the known statuses in the rules view, from artboard R01. Other statuses follow, by name.
// It is a display order only. It does not say that the platform runs one status before another.
export const STATUS_ORDER: readonly string[] = ["Quotation", "Pending", "On Cover", "NTU", "Cancelled", "Lapsed", "Draft"];

// The statuses of the admin status list of a rule that are not case statuses. Core stores the status of a rule as
// text, so a rule at either status comes back with that text. Each gets its own status group, after the statuses of
// STATUS_ORDER (reading RULE_ONLY_STATUS_GROUPS). The rule test offers On Save Questions (reading
// ON_SAVE_QUESTIONS_TESTED) and does not offer Referral (reading REFERRAL_NOT_TESTED).
export const RULE_ONLY_STATUSES: readonly string[] = ["Referral", "On Save Questions"];

// The comparisons ignore case and the spaces at the ends, so that each stored form of a rule-only status gets the
// same choice. The view grouping keeps the exact text (reading EXACT_CASE_SELECTORS).
const key = (status: string) => status.trim().toLowerCase();
const ruleOnlyKeys: ReadonlySet<string> = new Set(RULE_ONLY_STATUSES.map(key));

export function isRuleOnlyStatus(status: string): boolean {
  return ruleOnlyKeys.has(key(status));
}

// Referral as a rule status. The case status that the rules apply is "Referred".
export function isReferralRuleStatus(status: string): boolean {
  return key(status) === "referral";
}

export function isOnSaveQuestionsStatus(status: string): boolean {
  return key(status) === "on save questions";
}

export type ScopeGroupRules = {
  group: ScopeGroup;
  // Every rule of the group at the status, on and off, in run order.
  rules: RuleInRunOrder[];
};

export type StatusGroup = {
  status: string;
  // The rules that are switched on and off at the status.
  on: number;
  off: number;
  // Always the four scope groups, from 1 to 4. A group can be empty.
  groups: ScopeGroupRules[];
};

export type StatusGroups = {
  statuses: StatusGroup[];
  // Reading NULL_STATUS: a rule with a null status matches no status, so it is in no status group.
  // The view counts these rules, so that no rule is hidden without a count.
  noStatus: Rule[];
};

// A switched-off rule does not run (reading TIES). So it gets no run position and no tie mark.
export const runsWhenOn = (rule: Rule): boolean => rule.enabled;

// The display order of two statuses: STATUS_ORDER first, then the other statuses by name.
export function compareStatus(a: string, b: string): number {
  const ia = STATUS_ORDER.indexOf(a);
  const ib = STATUS_ORDER.indexOf(b);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? STATUS_ORDER.length : ia) - (ib === -1 ? STATUS_ORDER.length : ib);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function statusGroups(rules: readonly Rule[]): StatusGroups {
  const statuses = [...new Set(rules.flatMap((rule) => (rule.caseRecordStatus === null ? [] : [rule.caseRecordStatus])))].sort(
    compareStatus,
  );
  return {
    statuses: statuses.map((status) => {
      const ordered = rulesInRunOrder(rules, status, { runs: runsWhenOn });
      const on = ordered.filter((item) => item.rule.enabled).length;
      const groups = ([1, 2, 3, 4] as const).map((group) => ({ group, rules: ordered.filter((item) => item.group === group) }));
      return { status, on, off: ordered.length - on, groups };
    }),
    noStatus: rules.filter((rule) => rule.caseRecordStatus === null),
  };
}
