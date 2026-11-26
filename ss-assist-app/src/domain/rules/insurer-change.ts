// The read-only list for an insurer change: a run-off of an insurer, or a new insurer that takes the rules of an
// old insurer. Code makes each line and its reason from a fixed template. Assist writes nothing.
// See READINGS: INSURER_RUN_OFF, INSURER_ADD, RULE_MATCH, and COMPARE_READS_ON_RULES in readings.ts.
import { ruleKey, switchedOnRulesOf } from "./compare";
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

// The words at the start of a sentence.
function sentenceStart(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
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

// run-off: each switched-on rule under from. add: each switched-on rule under from with no equal switched-on rule
// under to. Each line has a reason.
export function insurerChange(rules: readonly Rule[], change: InsurerChange, names: ReadonlyMap<number, string>): InsurerChangeLine[] {
  const fromRules = switchedOnRulesOf(rules, change.from).sort(byStatus);
  const from = insurerWords(change.from, names);
  if (change.mode === "run-off") {
    return fromRules.map((rule) => line(rule, `${placeWords(rule, names)} A run-off of ${from} touches each switched-on rule under it.`));
  }
  const toKeys = new Set(switchedOnRulesOf(rules, change.to).map(ruleKey));
  const to = insurerWords(change.to, names);
  return fromRules
    .filter((rule) => !toKeys.has(ruleKey(rule)))
    .map((rule) =>
      line(rule, `${placeWords(rule, names)} ${sentenceStart(to)} has no switched-on rule with the same status, record type, conditions, and actions.`),
    );
}
