import type { Coverage, RuleTestResult } from "../../domain/rule-test/run";
import { plural } from "../text";

// The fixed text of the rule test, filled by code. A text here holds counts and rule ids only, never a case value.

export const READING_LABEL = "Assist's reading of the rules, not a platform run.";

// The rules that Assist decided: fired or did not fire.
export function evaluatedCount(coverage: Coverage): number {
  return coverage.fired + coverage.didNotFire;
}

// "Coverage: 44 rules apply to the test. 38 evaluated, 6 not evaluated." A run that stopped also counts the question
// and the rest. The count names the rules that apply to the test, so it differs from the rule count of the Rules tab.
export function coverageLine(coverage: Coverage): string {
  if (coverage.rules === 0) return "Coverage: no rule at this status applies to the test.";
  const apply = coverage.rules === 1 ? "1 rule applies" : `${coverage.rules} rules apply`;
  let text = `Coverage: ${apply} to the test. ${evaluatedCount(coverage)} evaluated, ${coverage.notEvaluated} not evaluated.`;
  if (coverage.questions > 0) text += ` ${coverage.questions} ${coverage.questions === 1 ? "needs" : "need"} an answer.`;
  if (coverage.notReached > 0) text += ` ${coverage.notReached} not reached.`;
  return text;
}

// The one line that the rule test adds to the conversation. Counts only.
export function testReply(result: RuleTestResult): string {
  if (result.refused !== null) return `I did not run the test. ${result.refused}`;
  const { coverage } = result;
  const head = "This is my reading of the rules, not a platform run.";
  if (coverage.rules === 0) return `${head} No rule at this status applies to the test.`;
  const applies = coverage.rules === 1 ? "1 rule applies" : `${coverage.rules} rules apply`;
  // The counts add up to the rules that apply, as in coverageLine.
  const parts = [
    `${coverage.fired} would fire`,
    `${coverage.didNotFire} would not fire`,
    `${coverage.notEvaluated} ${coverage.notEvaluated === 1 ? "is" : "are"} not evaluated`,
  ];
  if (coverage.questions > 0) parts.push(`${coverage.questions} ${coverage.questions === 1 ? "needs" : "need"} an answer`);
  if (coverage.notReached > 0) parts.push(`${coverage.notReached} ${coverage.notReached === 1 ? "is" : "are"} not reached`);
  const last = parts.pop();
  return `${head} ${applies}: ${parts.join(", ")}, and ${last}.`;
}

// "rule 201", "rule 201, rule 205".
export function ruleList(ids: readonly number[]): string {
  return ids.length === 1 ? `rule ${ids[0]}` : `rules ${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}`;
}
