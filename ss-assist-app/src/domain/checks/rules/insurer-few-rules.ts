import { isAnyInsurer } from "../../rules/run-order";
import { ruleFailed, ruleNotEvaluated, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Underwriter need, the panel of insurers: find an insurer on the scheme with far fewer rules than the other insurers.
//
// For each named insurer on the scheme record, the check counts the switched-on rules with that insurerId, at every
// status and record type. Rules under any insurer (insurerId 0) count for no insurer. The check compares the count
// with the median count of the other named insurers on the scheme. A count below FEW_RULES_SHARE of that median fails.
// The finding is about an insurer, not a rule, so it names no rule. It counts as a warning, but on no rule row.

// The threshold: a quarter of the median. Spec open question 4: Nic or the underwriters may choose another share.
// FEW_RULES_SHARE_WORDS must name the same share.
export const FEW_RULES_SHARE = 0.25;
const FEW_RULES_SHARE_WORDS = "a quarter";

const TEXT = {
  notRead: "Assist did not read the insurers of the scheme.",
  tooFew: "The scheme has fewer than two named insurers, so Assist has no insurers to compare.",
} as const;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function rulesText(count: number): string {
  return `${count} switched-on ${count === 1 ? "rule" : "rules"}`;
}

// The name of the insurer when Assist read it, otherwise "Insurer <id>". The words start a sentence.
function insurerWords(id: number, names: ReadonlyMap<number, string> | undefined): string {
  return names?.get(id) ?? `Insurer ${id}`;
}

export const insurerFewRules: RuleCheck = {
  id: "insurer-few-rules",
  title: "An insurer with far fewer rules than the others",
  source: "Underwriter need, the panel of insurers.",
  run: ({ rules, insurerIds, insurerNames }) => {
    if (insurerIds === null || insurerIds === undefined) return ruleNotEvaluated(TEXT.notRead);
    const named = [...new Set(insurerIds)].filter((id) => id !== 0).sort((a, b) => a - b);
    if (named.length < 2) return ruleNotEvaluated(TEXT.tooFew);

    const counts = new Map<number, number>(named.map((id) => [id, 0]));
    for (const rule of rulesThatRun(rules)) {
      if (isAnyInsurer(rule)) continue;
      const count = counts.get(rule.insurerId);
      if (count !== undefined) counts.set(rule.insurerId, count + 1);
    }

    const findings: RuleFinding[] = [];
    for (const id of named) {
      const count = counts.get(id) ?? 0;
      const others = median(named.filter((other) => other !== id).map((other) => counts.get(other) ?? 0));
      if (count >= others * FEW_RULES_SHARE) continue;
      findings.push({
        target: `insurer ${id}`,
        ruleIds: [],
        message: `${insurerWords(id, insurerNames)} has ${rulesText(count)}. The other named insurers on the scheme have a median of ${rulesText(others)}. ${count} is below ${FEW_RULES_SHARE_WORDS} of that median.`,
      });
    }
    return ruleFailed(findings);
  },
};
