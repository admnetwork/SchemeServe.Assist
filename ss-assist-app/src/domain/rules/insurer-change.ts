// The read-only list for an insurer change: a run-off of an insurer, or a new insurer that takes the rules of an
// old insurer. Code makes each line and its reason from a fixed template. Assist writes nothing.
// See READINGS: INSURER_RUN_OFF, INSURER_ADD, RULE_MATCH, and COMPARE_READS_ON_RULES in readings.ts.
import { ruleKey, switchedOffCount, switchedOnRulesOf } from "./compare";
import { compareStatus } from "./status-groups";
import type { Rule } from "./types";

export type InsurerChange = { mode: "run-off"; from: number } | { mode: "add"; from: number; to: number };

export type InsurerChangeLine = {
  ruleId: number;
  status: string | null;
  recordType: string | null;
  rule: Rule;
  // Plain words for an underwriter, from a fixed template.
  reason: string;
};

// The name of the insurer when Assist read it, otherwise "insurer <id>".
function insurerWords(id: number, names: ReadonlyMap<number, string>): string {
  return names.get(id) ?? `insurer ${id}`;
}

function placeWords(rule: Rule, names: ReadonlyMap<number, string>): string {
  const status = rule.caseRecordStatus === null ? "no status" : `status ${rule.caseRecordStatus}`;
  const recordType = rule.caseRecordType === null ? "no record type" : `record type ${rule.caseRecordType}`;
  return `Rule ${rule.ruleId} is under ${insurerWords(rule.insurerId, names)} at ${status}, ${recordType}.`;
}

// By status in the display order, with a null status last, then by rule id.
function byStatus(a: Rule, b: Rule): number {
  if (a.caseRecordStatus !== b.caseRecordStatus) {
    if (a.caseRecordStatus === null) return 1;
    if (b.caseRecordStatus === null) return -1;
    return compareStatus(a.caseRecordStatus, b.caseRecordStatus);
  }
  return a.ruleId - b.ruleId;
}

function line(rule: Rule, reason: string): InsurerChangeLine {
  return { ruleId: rule.ruleId, status: rule.caseRecordStatus, recordType: rule.caseRecordType, rule, reason };
}

export type InsurerChangeList = {
  lines: InsurerChangeLine[];
  // The number of switched-off rules under from that the list leaves out (reading COMPARE_READS_ON_RULES).
  switchedOffLeftOut: number;
};

// run-off: each switched-on rule under from. add: each switched-on rule under from with no equal switched-on rule
// under to or under any insurer (reading INSURER_ADD). Each line has a reason. A sentence never starts with an
// insurer name, so the words keep the case of the record value.
export function insurerChange(rules: readonly Rule[], change: InsurerChange, names: ReadonlyMap<number, string>): InsurerChangeList {
  const fromRules = switchedOnRulesOf(rules, change.from).sort(byStatus);
  const switchedOffLeftOut = switchedOffCount(rules, change.from);
  const from = insurerWords(change.from, names);
  if (change.mode === "run-off") {
    const lines = fromRules.map((rule) => line(rule, `${placeWords(rule, names)} A run-off of ${from} touches each switched-on rule under it.`));
    return { lines, switchedOffLeftOut };
  }
  const coveredKeys = new Set([...switchedOnRulesOf(rules, change.to), ...switchedOnRulesOf(rules, 0)].map(ruleKey));
  const to = insurerWords(change.to, names);
  const lines = fromRules
    .filter((rule) => !coveredKeys.has(ruleKey(rule)))
    .map((rule) =>
      line(
        rule,
        `${placeWords(rule, names)} No switched-on rule under ${to} or under any insurer has the same status, record type, conditions, and actions.`,
      ),
    );
  return { lines, switchedOffLeftOut };
}
