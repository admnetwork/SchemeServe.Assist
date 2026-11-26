import { includeWithoutRemove } from "./include-without-remove";
import { insurerFewRules } from "./insurer-few-rules";
import { missingManualTwin } from "./missing-manual-twin";
import { missingReference } from "./missing-reference";
import { sameRuleTwoTypes } from "./same-rule-two-types";
import { twoDocumentRules } from "./two-document-rules";
import { ruleNotEvaluated, type RuleCheck, type RuleCheckInput, type RuleCheckOutcome, type RuleCheckResult, type RuleFinding } from "./types";

// Every rule check, in the order of the Warnings tab. Tasks 7 and 8 add their checks here.
export const RULE_CHECKS: readonly RuleCheck[] = [
  sameRuleTwoTypes,
  includeWithoutRemove,
  missingManualTwin,
  missingReference,
  twoDocumentRules,
  insurerFewRules,
];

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
  return new Map([...warningsOnRules(results)].map(([ruleId, warnings]) => [ruleId, warnings.length]));
}

// One warning on one rule: the finding, and the check that gave it.
export type RuleWarning = {
  checkId: string;
  title: string;
  source: string;
  finding: RuleFinding;
};

// The warnings on each rule, in the order of the checks. A finding is a warning on the first rule that it names.
export function warningsOnRules(results: readonly RuleCheckResult[]): Map<number, RuleWarning[]> {
  const byRule = new Map<number, RuleWarning[]>();
  for (const result of results) {
    if (result.state !== "failed") continue;
    for (const finding of result.findings) {
      const ruleId = finding.ruleIds[0];
      if (ruleId === undefined) continue;
      const warning = { checkId: result.id, title: result.title, source: result.source, finding };
      const list = byRule.get(ruleId);
      if (list) list.push(warning);
      else byRule.set(ruleId, [warning]);
    }
  }
  return byRule;
}
