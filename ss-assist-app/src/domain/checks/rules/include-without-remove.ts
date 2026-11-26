import { isAnyInsurer, isAnyRecordType, rulesInRunOrder } from "../../rules/run-order";
import type { Rule } from "../../rules/types";
import { parameterValue, ruleFailed, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Underwriter convention on bespoke schemes, from the session of 2026-11-23: a rule that includes an endorsement
// needs an earlier rule that removes the same endorsement. Without it, on a requote, the endorsement can stay on
// when it should not.
//
// For each Include Endorsement action of a switched-on rule, the check looks for a Remove Endorsement action of the
// same identifier on another switched-on rule that:
// - has the same status,
// - has the same or a wider scope: insurer 0 or the same insurer, and record type All or the same record type,
// - runs earlier in run order at that status (readings SCOPE_GROUPS, PRIORITY_IN_GROUP, and TIES).
// A remove in the same rule does not count, because Core stores no order of actions.
// The identifier comparison is exact. An include with an empty identifier is skipped.
// Action type names and the parameter name come from query D1 (docs/core-contract-questions.md).

const INCLUDE = "Include Endorsement";
const REMOVE = "Remove Endorsement";
const IDENTIFIER = "EndorsementValue";
const EFFECT = "On a requote the endorsement can stay on when it should not.";

function identifiers(rule: Rule, actionTypeName: string): string[] {
  return rule.actions
    .filter((action) => action.actionTypeName === actionTypeName)
    .map((action) => parameterValue(action.parameters, IDENTIFIER))
    .filter((value): value is string => value !== null);
}

// True when every case that the narrow rule applies to also gets the wide rule.
function coversScope(wide: Rule, narrow: Rule): boolean {
  const insurer = isAnyInsurer(wide) || wide.insurerId === narrow.insurerId;
  const recordType = isAnyRecordType(wide) || wide.caseRecordType === narrow.caseRecordType;
  return insurer && recordType;
}

function statusFindings(rules: readonly Rule[], status: string): RuleFinding[] {
  const ordered = rulesInRunOrder(rules, status);
  const findings: RuleFinding[] = [];
  ordered.forEach(({ rule }, index) => {
    const earlier = ordered.slice(0, index).map((item) => item.rule).filter((other) => coversScope(other, rule));
    const removed = new Set(earlier.flatMap((other) => identifiers(other, REMOVE)));
    for (const identifier of new Set(identifiers(rule, INCLUDE))) {
      if (removed.has(identifier)) continue;
      findings.push({
        target: String(rule.ruleId),
        ruleIds: [rule.ruleId],
        message: `Rule ${rule.ruleId} includes endorsement ${identifier} at ${status}. No earlier rule at that status, in the same or a wider scope, removes ${identifier}. ${EFFECT}`,
      });
    }
  });
  return findings;
}

export const includeWithoutRemove: RuleCheck = {
  id: "include-without-remove",
  title: "An Include Endorsement with no earlier remove",
  source: "Underwriter convention, bespoke schemes. Session of 2026-11-23.",
  run: ({ rules }) => {
    const running = rulesThatRun(rules);
    // Reading NULL_STATUS: a rule with a null status matches no status, so it is in no run order.
    const statuses = [...new Set(running.flatMap((rule) => (rule.caseRecordStatus === null ? [] : [rule.caseRecordStatus])))].sort();
    return ruleFailed(statuses.flatMap((status) => statusFindings(running, status)));
  },
};
