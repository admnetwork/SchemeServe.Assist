import { includeWithoutRemove } from "./include-without-remove";
import { sameRuleTwoTypes } from "./same-rule-two-types";
import { ruleNotEvaluated, type RuleCheck, type RuleCheckInput, type RuleCheckOutcome, type RuleCheckResult } from "./types";

// Every rule check, in the order of the Warnings tab. Tasks 7 and 8 add their checks here.
export const RULE_CHECKS: readonly RuleCheck[] = [sameRuleTwoTypes, includeWithoutRemove];

// Fixed text. The reason never holds the error message, because it can hold values from the rules.
const THREW = "The check stopped with an error, so Assist shows no result for it.";

function outcome(check: RuleCheck, input: RuleCheckInput): RuleCheckOutcome {
  try {
    return check.run(input);
  } catch {
    return ruleNotEvaluated(THREW);
  }
}

// Run each rule check on the input. It never throws. A check that throws gives "not evaluated".
// Each result has level "warn": a warning never blocks anything.
export function runRuleChecks(input: RuleCheckInput, checks: readonly RuleCheck[] = RULE_CHECKS): RuleCheckResult[] {
  return checks.map((check) => ({ id: check.id, level: "warn", title: check.title, source: check.source, ...outcome(check, input) }));
}

// The count of warnings: one for each finding of a failed check. A check that was not evaluated gives none.
export function warningCount(results: readonly RuleCheckResult[]): number {
  return results.reduce((sum, result) => sum + (result.state === "failed" ? result.findings.length : 0), 0);
}

// The count of warnings on each rule. A finding counts on the first rule that it names.
export function warningsByRule(results: readonly RuleCheckResult[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const result of results) {
    if (result.state !== "failed") continue;
    for (const finding of result.findings) {
      const ruleId = finding.ruleIds[0];
      if (ruleId === undefined) continue;
      counts.set(ruleId, (counts.get(ruleId) ?? 0) + 1);
    }
  }
  return counts;
}
