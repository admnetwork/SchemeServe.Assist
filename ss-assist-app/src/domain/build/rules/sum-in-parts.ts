import { contentWords } from "../spec-texts";
import { numbersIn } from "./quote-numbers";
import { isDateMeasure, type CheckedResult, type RuleTest } from "./result";

// Finds one limit of a text that became a limit on each of two or more answers (slice 18). No condition of SchemeServe adds two questions or
// two columns: a total reads one column (docs/rule-engine.md). So when the text means the total, a case where only the sum is over the limit
// is lost. Code cannot know what the text means. It says nothing only when the text clearly gives each answer its own limit.

// isClear: the text or the model has a word for a sum. isBelow: the limit is a highest value that the answers must be under. The rule then
// applies to too many cases, and not to too few.
export type SumInParts = { isClear: boolean; isBelow: boolean };

// The words for a sum. They choose only between the two questions of the page. "Together with" joins two facts.
const SUM = /\b(together(?!\s+with\b)|combined|aggregated?|added|adds?\s+up|sum\s+of)\b/i;
// The model says in "untested" what is lost. There it also has these words.
const SUM_LOST = /\b(sum|total|adds?|adding)\b/i;

// The words of a limit beside its number.
const COMPARISON = String.raw`(?:(?:more|less|fewer|greater|higher|lower|larger|smaller)\s+than|over|above|under|below|exceed(?:s|ed|ing)?|at\s+least|at\s+most|up\s+to)`;
const BEFORE = new RegExp(String.raw`(?:\b${COMPARISON}\s*)?$`, "i");
const AFTER = /^\s*or\s+(?:more|less|fewer|over|under|above|below|greater|higher|lower)\b/i;
// "Each over 40", but not "for each over 40".
const EACH_BEFORE = /(?<!\b(?:for|across|of|in|between|from|on|to|with|by|over|at)\s+)\b(?:each|either|both)\s*$/i;
const EACH_AFTER = /^\s*each\s*(?:[.;,)]|$)/i;
const ANY_OF_THESE = /(?<!\bof\s+)\bany\s+of\s+these\s*$/i;

const OR = /\bor\b/i;
const AND = /\b(?:and|plus)\b|[&+]/i;
// The words beside "or" that say nothing about a sum: the action, the comparison, and a name for a case or for a number.
const GENERAL = contentWords("refer refers referred referral decline declines declined underwriter case risk policy when either amount value number more less fewer greater higher lower larger smaller than over above under below exceed exceeds exceeded exceeding least most up");
// The words that can be between an answer and its own limit.
const BESIDE = new Set("a an the is are of for in to on".split(" "));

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

type Place = { start: number; end: number };

// The limit in the text, each time that it is there, with its comparison. For whole numbers, "over 40" is "at least 41".
function writtenLimits(text: string, { operator, value }: Limit): (Place & { hasComparison: boolean })[] {
  const step = operator === "Greater_Than_Or_EqualTo" || operator === "Less_Than" ? -1 : 1;
  return numbersIn(text)
    .filter(({ values }) => values.includes(value) || values.includes(value + step))
    .map(({ text: digits, start }) => {
      const [before, after] = [BEFORE.exec(text.slice(0, start))![0], AFTER.exec(text.slice(start + digits.length))?.[0] ?? ""];
      return { start: start - before.length, end: start + digits.length + after.length, hasComparison: before + after !== "" };
    });
}

// The places of each answer in the text, by a word that only its own question has.
function placesOf(text: string, words: readonly ReadonlySet<string>[]): Place[][] {
  const all = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map(({ 0: word, index }) => ({ start: index, end: index + word.length, words: [...contentWords(word)] }));
  return words.map((own, index) => all.filter((place) => place.words.some((word) => own.has(word) && !words.some((other, at) => at !== index && other.has(word)))));
}

// True when each answer has its own limit beside it, such as "fee over 40 and dogs over 40". A number with no comparison can be a remark.
function hasOwnLimits(text: string, limits: ReturnType<typeof writtenLimits>, places: readonly Place[][], words: readonly ReadonlySet<string>[]): boolean {
  const isBeside = (from: number, to: number, own: ReadonlySet<string>) => {
    const between = from <= to ? text.slice(from, to) : null;
    return between !== null && !/[^\p{L}\p{N}\s'’-]/u.test(between) && (between.match(/[\p{L}\p{N}]+/gu) ?? []).every((word) => BESIDE.has(word.toLowerCase()) || [...contentWords(word)].some((one) => own.has(one)));
  };
  const sides = [(place: Place, limit: Place, own: ReadonlySet<string>) => isBeside(place.end, limit.start, own), (place: Place, limit: Place, own: ReadonlySet<string>) => isBeside(limit.end, place.start, own)];
  return sides.some((isAt) => {
    const found = places.map((own, index) => limits.find((limit) => limit.hasComparison && own.some((place) => isAt(place, limit, words[index]!))));
    return found.every((limit) => limit !== undefined) && new Set(found).size === places.length;
  });
}

// True when the text clearly gives each answer its own limit. In each other case, the person must say what the text means.
function isForEachAnswer(text: string, limit: Limit, textOf: (name: string) => string): boolean {
  const words = [...limit.names].map((name) => contentWords(textOf(name)));
  const [limits, places] = [writtenLimits(text, limit), placesOf(text, words)];
  if (limits.some(({ start, end }) => EACH_BEFORE.test(text.slice(0, start)) || EACH_AFTER.test(text.slice(end)))) return true;
  if (hasOwnLimits(text, limits, places, words)) return true;
  // Another word can say that the limit is for the total, such as "in total" or "between them". A question can have such a word too.
  const isKnown = (word: string) => GENERAL.has(word) || (!SUM.test(word) && !SUM_LOST.test(word) && words.some((own) => own.has(word)));
  const hasOnlyKnown = (rest: string) => [...contentWords(rest)].every(isKnown);
  const rest = limits.reduceRight((left, { start, end }) => `${left.slice(0, start)} ${left.slice(end)}`, text);
  if (limits.some(({ start }) => ANY_OF_THESE.test(text.slice(0, start))) && hasOnlyKnown(rest.replace(/\bany\s+of\s+these\b/i, " "))) return true;
  const first = places.flatMap(([place]) => place ?? []).sort((a, b) => a.start - b.start);
  if (first.length < places.length || limits.length === 0 || !hasOnlyKnown(rest)) return false;
  const gaps = first.slice(1).map(({ start }, index) => text.slice(first[index]!.end, start).replace(new RegExp(AFTER.source.slice(1), "gi"), " "));
  return gaps.some((gap) => OR.test(gap)) && !gaps.some((gap) => AND.test(gap));
}

// text: the quoted words of the rule. untested: what the model says that no condition tests. textOf gives the words of a question.
export function sumInParts({ rules }: Pick<CheckedResult, "rules">, { text, untested, beside = [] }: { text: string; untested: string | null; beside?: CheckedResult["rules"] }, textOf: (name: string) => string): SumInParts | null {
  const found = sharedLimits(rules, beside).flatMap((limit): SumInParts[] => {
    if (isForEachAnswer(text, limit, textOf)) return [];
    return [{ isClear: SUM.test(text) || SUM.test(untested ?? "") || SUM_LOST.test(untested ?? ""), isBelow: limit.operator.startsWith("Less") }];
  });
  return found.find(({ isClear }) => isClear) ?? found[0] ?? null;
}
