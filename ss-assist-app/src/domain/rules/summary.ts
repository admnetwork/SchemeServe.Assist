import type { Rule } from "./types";

// Counts for the summary line of the rules view. It holds counts only.
// Insurer 0 (any insurer) counts as one insurer scope. A null record type counts as one record type
// (reading NULL_RECORD_TYPE). A null status counts as one status.
export type RulesSummary = {
  rules: number;
  insurerScopes: number;
  recordTypes: number;
  statuses: number;
  switchedOff: number;
};

// insurerScopes counts insurer 0 as one scope. So a scheme with any-insurer rules and six named insurers gives 7.
export function summarizeRules(rules: readonly Rule[]): RulesSummary {
  return {
    rules: rules.length,
    insurerScopes: new Set(rules.map((rule) => rule.insurerId)).size,
    recordTypes: new Set(rules.map((rule) => rule.caseRecordType)).size,
    statuses: new Set(rules.map((rule) => rule.caseRecordStatus)).size,
    switchedOff: rules.filter((rule) => !rule.enabled).length,
  };
}
