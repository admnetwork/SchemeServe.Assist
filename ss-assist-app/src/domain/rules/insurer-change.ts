// The read-only list for an insurer change: a run-off of an insurer, or a new insurer that takes the rules of an
// old insurer. The view says what each rule does in words. A line has a reason only when the reason is not the same
// fixed text on each line. Assist writes nothing.
// See READINGS: INSURER_RUN_OFF, INSURER_ADD, RULE_MATCH, RULE_PAIR, and COMPARE_READS_ON_RULES in readings.ts.
import { byRunOrder, pairRules, ruleKey, switchedOffCount, switchedOnRulesOf } from "./compare";
import type { Rule } from "./types";

export type InsurerChange = { mode: "run-off"; from: number } | { mode: "add"; from: number; to: number };

export type InsurerChangeLine = {
  ruleId: number;
  status: string | null;
  recordType: string | null;
  rule: Rule;
  // Plain words for an underwriter, from a fixed template. Null when the list heading gives the reason once.
  reason: string | null;
  // The rule under to that pairs with this rule (reading RULE_PAIR). It differs in a value.
  similarRuleId?: number;
};

// The name of the insurer when Assist read it, otherwise "insurer <id>".
function insurerWords(id: number, names: ReadonlyMap<number, string>): string {
  return names.get(id) ?? `insurer ${id}`;
}

function line(rule: Rule, reason: string | null): InsurerChangeLine {
  return { ruleId: rule.ruleId, status: rule.caseRecordStatus, recordType: rule.caseRecordType, rule, reason };
}

export type InsurerChangeList = {
  lines: InsurerChangeLine[];
  // The number of switched-off rules under from that the list leaves out (reading COMPARE_READS_ON_RULES).
  switchedOffLeftOut: number;
};

// run-off: each switched-on rule under from. add: each switched-on rule under from with no equal switched-on rule
// under to or under any insurer (reading INSURER_ADD). The lines are by status in run order. In add, a rule that
// pairs with a rule under to (reading RULE_PAIR) names that rule. A sentence never starts with an insurer name, so
// the words keep the case of the record value.
export function insurerChange(rules: readonly Rule[], change: InsurerChange, names: ReadonlyMap<number, string>): InsurerChangeList {
  const fromRules = switchedOnRulesOf(rules, change.from).sort(byRunOrder);
  const switchedOffLeftOut = switchedOffCount(rules, change.from);
  if (change.mode === "run-off") return { lines: fromRules.map((rule) => line(rule, null)), switchedOffLeftOut };
  const toRules = switchedOnRulesOf(rules, change.to);
  const coveredKeys = new Set([...toRules, ...switchedOnRulesOf(rules, 0)].map(ruleKey));
  const missing = fromRules.filter((rule) => !coveredKeys.has(ruleKey(rule)));
  // A rule under to that equals a rule under from is taken. Only the missing rules look for a pair.
  const fromKeys = new Set(fromRules.map(ruleKey));
  const free = toRules.filter((rule) => !fromKeys.has(ruleKey(rule)));
  const pairedWith = new Map(pairRules(missing, free).pairs.map((pair) => [pair.left, pair.right]));
  const to = insurerWords(change.to, names);
  const lines = missing.map((rule) => {
    const other = pairedWith.get(rule);
    if (other === undefined) return line(rule, null);
    return { ...line(rule, `Rule ${other.ruleId} under ${to} has the same conditions and actions, with another value.`), similarRuleId: other.ruleId };
  });
  return { lines, switchedOffLeftOut };
}
