import { contentWords } from "../spec-texts";
import { numbersIn } from "./quote-numbers";
import { isDateMeasure, type CheckedResult, type RuleTest } from "./result";

// Finds one limit of a text that became a limit on each of two or more answers (slice 18). No condition of SchemeServe adds two questions or
// two columns: a total reads one column (docs/rule-engine.md). So when the text means the total, a case where only the sum is over the limit
// is lost. Code cannot know what the text means. It says nothing only when the text clearly gives each answer its own limit.

// isClear: the text or the model has a word for a sum. isBelow: the limit is a highest value that the answers must be under. The rule then
// applies to too many cases, and not to too few.
export type SumInParts = { isClear: boolean; isBelow: boolean };

// The words for a sum. "Together with" joins two facts.
const SUM = /\b(together(?!\s+with\b)|combined|aggregated?|added|adds?\s+up|sum\s+of)\b/i;
// The model says in "untested" what is lost. There it also has these words.
const SUM_LOST = /\b(sum|total|adds?|adding)\b/i;

// "Or" between two answers, and not in "40 or more".
const OR = /\bor\b(?!\s+(?:more|less|fewer|over|under|above|below|greater|higher|lower)\b)/i;
const AND = /\b(?:and|plus)\b|[&+]/i;
// "Each over 40", "are both over 40", and "40 each". In "each kennel" and "in each year", the word is about another thing.
const VALUE = String.raw`(?:\s+(?:is|are|was|were|be|being|of))*\s*(?:(?:more|less|fewer|greater|higher|lower|over|under|above|below|exceed\w*|at\s+(?:least|most))\b|£|\d|[.;,)|]|$)`;
const OF_THESE = String.raw`(?:any|either|each)(?:\s+one)?\s+of\s+(?:these|them|which)`;
const EACH = new RegExp(String.raw`\b(?:each|either|both|individually|separately|alone|on\s+(?:its|their)\s+own|${OF_THESE})${VALUE}`, "i");
const ANY_OF_THESE = new RegExp(String.raw`\b${OF_THESE}${VALUE}`, "i");

// The missing fact of such a rule, for the call that suggests questions, when the model says nothing about the sum.
export const SUM_FACT = "The total of the amounts together. A rule cannot add them.";

const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
const keyOf = (test: RuleTest) => JSON.stringify([test.measure, nameOf(test), test.operator, test.testValue]);
const isLimit = ({ measure, operator, testValue }: RuleTest) => !isDateMeasure(measure) && operator !== "Equal_To" && operator !== "Not_Equal_To" && testValue !== "" && Number(testValue) > 0;

type Limit = { operator: RuleTest["operator"]; value: number; names: Set<string> };

// The limits that two or more answers have: in one rule, or in two rules that are the same apart from that answer. beside has the rules of
// other results for the same words.
function sharedLimits(all: CheckedResult["rules"], beside: CheckedResult["rules"]): Limit[] {
  // A test for a filled answer goes with its limit.
  const withoutBlank = (tests: readonly RuleTest[]) => tests.filter(({ testValue }) => testValue !== "");
  const [rules, others] = [all.map(withoutBlank), beside.map(withoutBlank)];
  const limits = new Map<string, Limit>();
  const add = (tests: readonly RuleTest[]) => {
    for (const test of tests) {
      const key = JSON.stringify([test.operator, Number(test.testValue)]);
      const limit = limits.get(key) ?? { operator: test.operator, value: Number(test.testValue), names: new Set() };
      limits.set(key, { ...limit, names: limit.names.add(nameOf(test)) });
    }
  };
  const isSame = (a: RuleTest, b: RuleTest) => a.operator === b.operator && Number(a.testValue) === Number(b.testValue) && nameOf(a) !== nameOf(b);
  for (const [index, tests] of rules.entries()) {
    const own = tests.filter(isLimit);
    add(own.filter((test) => own.some((other) => isSame(test, other))));
    for (const other of [...rules.slice(index + 1), ...others]) {
      const [ours, theirs] = [new Set(tests.map(keyOf)), new Set(other.map(keyOf))];
      const apart = [...tests.filter((test) => !theirs.has(keyOf(test))), ...other.filter((test) => !ours.has(keyOf(test)))];
      if (tests.length === other.length && apart.length === 2 && apart.every(isLimit) && isSame(apart[0]!, apart[1]!)) add(apart);
    }
  }
  return [...limits.values()].filter(({ names }) => names.size > 1);
}

// The first place in the text of each answer, by a word that only its own question has. Null when the text does not have one for each.
function placesOf(text: string, names: readonly string[], textOf: (name: string) => string): number[] | null {
  const words = names.map((name) => contentWords(textOf(name)));
  const places = words.map((own, index) => {
    const isOwn = (word: string) => own.has(word) && !words.some((other, at) => at !== index && other.has(word));
    return [...text.matchAll(/[\p{L}\p{N}]+/gu)].find(({ 0: word }) => [...contentWords(word)].some(isOwn))?.index;
  });
  return places.some((place) => place === undefined) ? null : (places as number[]).sort((a, b) => a - b);
}

// True when the text clearly gives each answer its own limit.
function isForEachAnswer(text: string, { value, names }: Limit, textOf: (name: string) => string): boolean {
  if (ANY_OF_THESE.test(text)) return true;
  // For whole numbers, "over 40" is "at least 41".
  const written = [value, value - 1, value + 1].map((one) => numbersIn(text).filter(({ values }) => values.includes(one))).sort((a, b) => b.length - a.length)[0]!;
  const places = placesOf(text, [...names], textOf);
  if (places === null) return written.length >= names.size;
  const between = places.slice(1).map((end, index) => [places[index]!, end] as const);
  if (written.length >= names.size && between.every(([from, to]) => written.some(({ start }) => start >= from && start < to))) return true;
  const gaps = between.map(([from, to]) => text.slice(from, to));
  return (gaps.some((gap) => OR.test(gap)) && !gaps.some((gap) => AND.test(gap))) || EACH.test(text.slice(places[0]));
}

// text: the quoted words of the rule. untested: what the model says that no condition tests. textOf gives the words of a question.
export function sumInParts({ rules }: Pick<CheckedResult, "rules">, { text, untested, beside = [] }: { text: string; untested: string | null; beside?: CheckedResult["rules"] }, textOf: (name: string) => string): SumInParts | null {
  const found = sharedLimits(rules, beside).flatMap((limit): SumInParts[] => {
    const isEach = isForEachAnswer(text, limit, textOf);
    const hasWord = SUM.test(text) || SUM.test(untested ?? "");
    if (isEach && !hasWord) return [];
    return [{ isClear: !isEach && (hasWord || SUM_LOST.test(untested ?? "")), isBelow: limit.operator.startsWith("Less") }];
  });
  return found.find(({ isClear }) => isClear) ?? found[0] ?? null;
}
