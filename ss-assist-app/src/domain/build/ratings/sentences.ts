import type { GivenItem } from "./reply";
import { eachParts, hasAnyNumber, numberWords, oneParts, periodWords, sentencesOf, timesWords, wordNumbers } from "./left-over";
import { contentWords, HEADING_STEMS, stemsOf } from "./price-words";
import { rowCells } from "./source-words";
import { hasPriceWord } from "./units";

// Which item uses each sentence of a paragraph (slice 12 Part B Task 24). A specification in prose can give all its prices in one paragraph, and
// each item then has the same unit. An item gives its unit and no quote, so code looks for the sentence of each item: its number, and the words
// of its name.
//
// A sentence with no item is not lost. The person sees it with the name of its section, unless it has general words only. No list of words can
// have each way to change a price, so the list of words only gives the order.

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

// The sentences of one item among all the items of its unit. The full text when no sentence is its own.
export function quoteOf(text: string, given: GivenItem, all: readonly GivenItem[]): string {
  if (!isProse(text)) return text;
  const own = ownersOf(text, all.map((one) => ({ one, given: one }))).filter(({ owners }) => owners.includes(given)).map(({ sentence }) => sentence);
  return own.length === 0 ? text : own.join(" ");
}

// The words of a sentence that change a price in a known way. They only put the sentence in the first part of the list and make it bold, so a
// word that is not here loses nothing: the sentence is then in the second part.
const PRICE_WORDS = /\b(?:premiums?|pric(?:e|es|ed|ing)|costs?|charg(?:e|es|ed)|rat(?:e|es|ed)|loadings?|discounts?|surcharges?|uplifts?|fees?|commissions?|tax(?:es)?|pay(?:s|able|ments?)?|paid)\b/gi;
export function priceSigns(sentence: string): string[] {
  const strong = [...numberWords(sentence).map(({ text }) => text), ...wordNumbers(sentence), ...timesWords(sentence), ...eachParts(sentence).map(({ words }) => words), ...oneParts(sentence, false).map(({ words }) => words), ...periodWords(sentence)];
  const found = strong.length > 0 ? strong : (sentence.match(PRICE_WORDS) ?? []);
  return found.filter((word, index) => !found.some((other, at) => at !== index && other.toLowerCase().includes(word.toLowerCase()) && (other.length > word.length || at < index)));
}

// True when a sentence gives a price: an amount with its sign, or a number or a multiplier beside a word of a price.
export const givesPrice = (sentence: string): boolean =>
  /[£€$%‰]|\b(?:GBP|EUR|USD|per ?cent)\b/i.test(sentence) ? hasAnyNumber(sentence) : (hasPriceWord(sentence) || sentence.search(PRICE_WORDS) !== -1) && (hasAnyNumber(sentence) || timesWords(sentence).length > 0 || eachParts(sentence).length > 0);

// True when the words that no price uses have an amount, and the sentence is about a charge.
export const namesCharge = (sentence: string, words: readonly string[]): boolean => sentence.search(PRICE_WORDS) !== -1 && words.some((word) => /[£€$%‰]|\b(?:GBP|EUR|USD|per ?cent)\b/i.test(word));

// True when a sentence says nothing: it has no number, and each word is a general one. "Default rules:" is a heading.
export const saysNothing = (sentence: string): boolean => !hasAnyNumber(sentence) && timesWords(sentence).length === 0 && periodWords(sentence).length === 0 && oneParts(sentence, false).length === 0 && eachParts(sentence).length === 0 && contentWords(sentence, new Set(sentence.endsWith(":") ? HEADING_STEMS : [])).length === 0;

// "for every £100 of the feed" is the unit of a rate.
const UNIT = /\b(?:each|every|per)\s+(?:£|€|\$|(?:GBP|EUR|USD)\s?)\s?[\d,]+/gi;
// The numbers and the multipliers of a sentence that no owner has. The line of an item that is not in the rating names only its own price, so
// another price in its sentence needs a line too.
export function otherNumbers(sentence: string, owners: readonly GivenItem[]): string[] {
  const texts = owners.flatMap(({ label, cells }) => [label, ...cells.flatMap(({ label: name, when }) => [name, ...when.flatMap(({ answers, from, to }) => [...(answers ?? []), from ?? "", to ?? ""])])]);
  const own = [...owners.flatMap((given) => namesOf(given).values), ...texts.flatMap((text) => numberWords(text).map(({ value }) => value))];
  const plain = sentence.replace(UNIT, " ");
  const counts = new Set([...numberWords(plain).map(({ text }) => text), ...texts.flatMap(wordNumbers)].map((text) => text.toLowerCase()));
  return [...numberWords(plain).filter(({ value }) => !own.some((one) => near(one, value))).map(({ text }) => text), ...periodWords(plain).filter((word) => !texts.some((text) => text.toLowerCase().includes(word.toLowerCase()))), ...wordNumbers(plain.replace(/\d[\d,.]*\s*(?:thousand|million|billion)/gi, " ")).filter((word) => !counts.has(word.toLowerCase())), ...timesWords(plain)];
}
