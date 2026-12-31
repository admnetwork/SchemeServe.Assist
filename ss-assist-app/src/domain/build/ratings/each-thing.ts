import type { QuestionSet } from "../../question-set/types";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, type RatedQuestion } from "./questions";
import type { GivenItem } from "./reply";
import { numbersIn } from "./source-numbers";

// A fixed price for each thing, such as "£15 for each horse" (slice 12 Part B Task 24). SchemeServe can multiply the amount by the answer of
// a number question of the policy (F34).
//
// Each price of the item must say it, directly after its amount. When nothing comes after the amount, the header of its column or a line above
// can say it, but only when no text near the price speaks of the policy, the whole, or one premium. In each other case the item stays out of
// the rating, because one price for the policy times a number is wrong.

// The text of a price. row: its row or sentence. around: the header of its column, and the lines above that are about the prices of the list.
// later: the sentences of the section with no amount that are about a price of the policy.
export type PriceText = { value: string; row: string; around: readonly string[]; later: readonly string[] };
export const OF_WHOLE = /\b(?:policy|policies|whole|entire|all|total|single|flat|fixed|any number of|one (?:premium|price|charge|cost|amount))\b/i;

const THING = String.raw`(?:for\s+)?(?:each|every)\s+|per\s+`;
const END = String.raw`(?=\s*(?:[.,;:|()]|$)|\s+(?:with|and|or|on|in|of|when|if|at|to|for|that|which|who)\b)`;
const AFTER = new RegExp(String.raw`^\s*(?:(?:${THING}))([a-z][a-z' -]*?)${END}`, "i");
const AROUND = new RegExp(String.raw`\b(?:${THING})([a-z][a-z' -]*?)${END}`, "i");
const AMOUNT = /(?:£|\bGBP\s?)([0-9][0-9,]*(?:\.[0-9]+)?)/gi;

type Said = { thing: string; words: string };
const said = (pattern: RegExp, text: string): Said | undefined => { const found = pattern.exec(text); return found?.[1] === undefined ? undefined : { thing: found[1], words: found[0].trim() }; };

function thingOf({ value, row, around }: PriceText): (Said & { isAround?: true }) | undefined {
  const amounts = [...row.matchAll(AMOUNT)];
  const own = amounts.filter(([, number]) => numbersIn(number ?? "").has(Number(value)));
  const [one] = own;
  if (one === undefined || own.length > 1) return undefined;
  const start = one.index + one[0].length;
  const after = row.slice(start, amounts.find(({ index }) => index > one.index)?.index).split("|")[0]!;
  if (contentWords(after).length === 0 && !/[a-z]/i.test(after)) {
    if ([row, ...around].some((text) => OF_WHOLE.test(text))) return undefined;
    const found = around.flatMap((text) => said(AROUND, text) ?? [])[0];
    return found === undefined ? undefined : { ...found, isAround: true };
  }
  return said(AFTER, after);
}

const COUNTS_THINGS = /\b(?:how many|numbers? of)\b/i;
const COUNT_WORDS = new Set(stemsOf("number numbers many how total count"));
// "carry" and "carried" are one word here.
const plainForm = (word: string) => word.replace(/ied$/, "y").replace(/(?:ed|ing)$/, "");
const wordsIn = (question: string, set: QuestionSet) => stemsOf(`${questionWords(set).textOf(question)} ${question.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ")}`);

// The item without its number question, and that question. The number must change no cell, so it can only be what the amount is for. asks: the
// words of the specification, when the text of the question has a word that the text of the prices and the name of the cover do not have. It can
// then count a part of the things only.
export function countedOf(given: GivenItem, prices: readonly PriceText[], set: QuestionSet, questions: ReadonlyMap<string, RatedQuestion>): { given: GivenItem; each: string; asks?: string } | undefined {
  if (given.basis !== "flat-premium" || prices.length === 0) return undefined;
  const isAny = (index: number) => given.cells.every(({ when }) => when[index]?.answers === null && when[index].from === null && when[index].to === null);
  const found = given.factors.flatMap(({ question }, index) => {
    const asked = question === null ? undefined : questions.get(question);
    return asked?.controlType === "Number" && asked.table === undefined && isAny(index) ? [{ index, each: asked.name }] : [];
  });
  const things = prices.map(thingOf);
  // The model can leave the number question out. The only question of the policy that counts the thing is then the number, and the person
  // answers for it.
  const isNamed = found.length > 0;
  const counts = (name: string) => things.every((thing) => thing !== undefined && stemsOf(thing.thing).every((word) => stemsOf(questionWords(set).textOf(name)).includes(word)));
  const [one, ...others] = isNamed ? found : [...questions.values()].filter(({ name, controlType, table }) => controlType === "Number" && table === undefined && COUNTS_THINGS.test(questionWords(set).textOf(name)) && counts(name)).map(({ name }) => ({ index: -1, each: name }));
  if (one === undefined || others.length > 0 || (!isNamed && given.factors.some(({ question }) => question === one.each))) return undefined;
  const words = new Set(wordsIn(one.each, set));
  if (!things.every((thing) => thing !== undefined && contentWords(thing.thing).length > 0 && stemsOf(thing.thing).every((word) => words.has(word)))) return undefined;
  const known = new Set([given.cover ?? "", ...prices.flatMap(({ row, around }) => [row, ...around])].flatMap(stemsOf).map(plainForm));
  const later = things.some((thing) => thing?.isAround) ? prices.flatMap((price) => price.later)[0] : undefined;
  const isSame = contentWords(questionWords(set).textOf(one.each), COUNT_WORDS).flatMap(stemsOf).every((word) => known.has(plainForm(word)));
  const without = <T>(list: readonly T[]) => list.filter((_, index) => index !== one.index);
  return {
    given: { ...given, factors: without(given.factors), cells: given.cells.map((cell) => ({ ...cell, when: without(cell.when) })) },
    each: one.each,
    ...(later !== undefined ? { asks: later } : isSame && isNamed ? {} : { asks: things[0]!.words }),
  };
}
