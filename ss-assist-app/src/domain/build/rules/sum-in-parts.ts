import type { CheckedResult, RuleTest } from "./result";

// Finds a limit for two answers together that became a rule on each answer alone (slice 18). No condition of SchemeServe adds two questions
// or two columns: a total reads one column (docs/rule-engine.md). So a case where only the sum is over the limit gives no referral.

// The words for a sum. "Together with" joins two facts.
const SUM = /\b(together(?!\s+with\b)|combined|aggregated?|added|adds?\s+up|sum\s+of)\b/i;
// The model says in "untested" what is lost. There it also has these words.
const SUM_LOST = /\b(sum|total|adds?|adding)\b/i;

// The missing fact of such a rule, for the call that suggests questions, when the model says nothing about the sum.
export const SUM_FACT = "The total of the amounts together. A rule cannot add them.";

const isLimit = ({ operator, testValue }: RuleTest) => operator !== "Equal_To" && operator !== "Not_Equal_To" && testValue !== "";
const whole = (test: RuleTest) => JSON.stringify([test.measure, test.question, test.column, test.operator, test.testValue]);

// True when the two rules are the same, apart from one limit that is on another answer.
function isSameLimit(one: readonly RuleTest[], other: readonly RuleTest[]): boolean {
  const [ours, theirs] = [new Set(one.map(whole)), new Set(other.map(whole))];
  const [left, right] = [one.filter((test) => !theirs.has(whole(test))), other.filter((test) => !ours.has(whole(test)))];
  const [a, b] = [left[0], right[0]];
  return left.length === 1 && right.length === 1 && isLimit(a!) && a!.measure === b!.measure && a!.operator === b!.operator && a!.testValue === b!.testValue;
}

// texts: the quoted words of the rule. untested: what the model says that no condition tests.
export function isSumInParts({ rules }: Pick<CheckedResult, "rules">, texts: readonly string[], untested: readonly string[]): boolean {
  if (![...texts, ...untested].some((text) => SUM.test(text)) && !untested.some((text) => SUM_LOST.test(text))) return false;
  return rules.some((one, index) => rules.slice(index + 1).some((other) => isSameLimit(one, other)));
}
