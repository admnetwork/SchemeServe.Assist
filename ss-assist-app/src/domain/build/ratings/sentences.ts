import type { GivenItem } from "./reply";
import { eachParts, limitWords, numberWords, periodWords, sentencesOf, timesWords } from "./left-over";
import { contentWords, namesIt, stemsOf } from "./price-words";
import { rowCells } from "./source-words";

// Which item uses each sentence of a paragraph (slice 12 Part B Task 24). A specification in prose can give all its prices in one paragraph, and
// each item then has the same unit. An item gives its unit and no quote, so code looks for the sentence of each item: its number, and the words
// of its name.
//
// A sentence with no item is not lost. When it can change a price, the person sees it with the name of its section.

const PRICE = /\b(?:premiums?|prices?|costs?|charges?|rates?|loadings?|discounts?)\b/i;
// "It is for small dogs" goes on with the sentence before.
const GOES_ON = /^(?:it|its|this|that|they|them|these|those|both|but|and|or|then|plus|also|otherwise|except|unless|only|in that case|for (?:this|that))\b/i;
// "These prices are for Wales" is about each price, and not about the sentence before.
const ABOUT_ALL = /^(?:these|those|the|all|our)\s+(?:\w+\s+)?(?:premiums|prices|costs|charges|rates|loadings|discounts)\b/i;
const goesOn = (sentence: string) => GOES_ON.test(sentence) && !ABOUT_ALL.test(sentence);

export const isProse = (text: string): boolean => rowCells(text).length === 0 && sentencesOf(text).length > 1;

const BASIS_NAMES: Partial<Record<GivenItem["basis"], readonly string[]>> = { fee: ["fee"], minimum: ["minimum", "smallest"], commission: ["commission"], tax: ["ipt", "tax"] };
type Names = { names: string[][]; values: number[] };
function namesOf({ label, cover, basis, cells }: GivenItem): Names {
  const own = [label, cover ?? "", ...cells.map((cell) => cell.label)].map((name) => [...new Set(contentWords(name).flatMap(stemsOf))]);
  return { names: [...own, ...(BASIS_NAMES[basis] ?? []).map((word) => [word])].filter((words) => words.length > 0), values: cells.flatMap(({ value }) => (value === null || !(Number(value) > 0) ? [] : [Number(value)])) };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const MOST = 0.5;

// The items of each sentence. An item with the number and a word of a name of the sentence has it. With no such item, the items with the most
// words of their name have it.
export function ownersOf<One>(text: string, items: readonly { one: One; given: GivenItem }[]): { sentence: string; owners: One[] }[] {
  const all = items.map((item) => ({ ...item, ...namesOf(item.given) }));
  const sentences = sentencesOf(text).map((sentence) => {
    const words = new Set(stemsOf(sentence));
    const numbers = numberWords(sentence).map(({ value }) => value);
    const scored = all.map(({ one, names, values }) => ({ one, share: Math.max(0, ...names.map((name) => name.filter((word) => words.has(word)).length / name.length)), hasValue: values.some((value) => numbers.some((number) => near(value, number))) }));
    const byValue = scored.filter(({ share, hasValue }) => share > 0 && hasValue);
    const best = Math.max(MOST, ...scored.map(({ share }) => share));
    return { sentence, numbers, owners: (byValue.length > 0 ? byValue : scored.filter(({ share }) => share >= best)).map(({ one }) => one) };
  });
  // The only place of the number of an item is its sentence, also when the sentence has no word of its name.
  for (const { one, values } of all) {
    const own = sentences.filter(({ numbers }) => values.some((value) => numbers.some((number) => near(value, number))));
    if (values.length > 0 && !own.some(({ owners }) => owners.includes(one))) for (const place of own.filter(({ owners }) => owners.length === 0)) place.owners.push(one);
  }
  sentences.forEach((place, index) => {
    if (index > 0 && place.owners.length === 0 && goesOn(place.sentence)) place.owners.push(...sentences[index - 1]!.owners);
  });
  return sentences.map(({ sentence, owners }) => ({ sentence, owners }));
}

// The sentences about one item, for a check that has no other item. Undefined: no sentence has its number.
export function sentencesFor(text: string, given: GivenItem): string | undefined {
  if (!isProse(text)) return undefined;
  const { values } = namesOf(given);
  const own = ownersOf(text, [{ one: given, given }]).filter(({ owners }) => owners.length > 0).map(({ sentence }) => sentence);
  return own.some((sentence) => numberWords(sentence).some(({ value }) => values.some((one) => near(one, value)))) ? own.join("\n") : undefined;
}

// True when a sentence with no item can change a price: a number, a multiplier, a price for each thing, a cover, or a limit of the prices.
export const canChangePrice = (sentence: string, covers: readonly string[]): boolean =>
  numberWords(sentence).length > 0 || timesWords(sentence).length > 0 || eachParts(sentence).length > 0 || covers.some((name) => namesIt(sentence, name)) || (PRICE.test(sentence) && [...limitWords(sentence), ...periodWords(sentence)].length > 0);

// The numbers of a sentence that no owner uses. The words of an item that is not in the rating do not explain another number.
export const hasOtherNumber = (sentence: string, owners: readonly GivenItem[]): boolean => {
  const numbers = numberWords(sentence);
  return numbers.length > 0 && !owners.some((given) => namesOf(given).values.some((value) => numbers.some((number) => near(value, number.value))));
};
