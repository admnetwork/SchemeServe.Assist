import type { Checklist, ChecklistItem } from "./spec-checklist";
import { withoutMarkup } from "./spec-quote";
import { canBeSame, plainWords, withoutNote } from "./spec-texts";

// The words of a question that need another text to have a meaning (slice 11 Task 35). A broker reads each question alone, so "Is it raced?" does not
// say what is raced. The rule of the prompts is QUESTION_TEXT_RULE in build-page.ts. This check finds a text that does not follow it.
//
// The check reads words and not grammar. It looks for a noun that the word can mean in the same question. So it can miss a word, and it can name one
// that is clear. The result is a line for the person, and never a change.

const TIMES = "day days week weeks month months year years hour hours time times";
const NO_NOUN = new Set(`${TIMES} as does has is its of same this those these them their they it was yes always who what which how many much`.split(" "));
const PEOPLE = new Set("people persons men women children staff".split(" "));
// "What type of mast is it?" names the mast.
const DETERMINERS = new Set("the a an each every any no one another this that of".split(" "));
// "Those who sail" and "those needed for air" say which ones.
const SAYS_WHICH = /^(?:who|whose|that|which|with|without|in|on|at|for|of|from|where|(?:\w+ed)|made|kept|held|given)$/;
const LEADING = /^(?:while|when|if|where|once|before|after|until)\b/;
const KNOWLEDGE = /\bto the best of (?:my|our|your|his|her|their) (?:knowledge|belief)\b/g;

const singular = (word: string) => (word.length > 3 && !/ss$/.test(word) ? word.replace(/s$/, "") : word);
const isPlural = (word: string) => PEOPLE.has(word) || (!NO_NOUN.has(word) && /\w\ws$/.test(word) && !/(?:ss|us|is)$/.test(word));
const hasPlural = (words: readonly string[]) => words.some(isPlural);
const hasSingular = (words: readonly string[]) => words.some((word, index) => DETERMINERS.has(words[index - 1] ?? "") && !NO_NOUN.has(word) && !isPlural(word));

// The words of the question that have no noun in it, in their order. Each one comes one time.
export function unclearWords(text: string): string[] {
  const clean = text.toLowerCase().replace(KNOWLEDGE, " ");
  const words = plainWords(clean).split(" ");
  // "While it is laid up, is the boat locked?" has its noun after the comma.
  const lead = LEADING.test(clean) && clean.includes(",") ? plainWords(clean.slice(0, clean.indexOf(","))).split(" ").length : 0;
  const found = words.filter((word, index) => {
    const before = [...words.slice(0, index), ...(index < lead ? words.slice(lead) : [])];
    const rest = words.slice(index + 1);
    const names = (noun: string | undefined) => noun !== undefined && before.some((one) => singular(one) === singular(noun));
    if (word === "you" || word === "your" || word === "yours") return true;
    if (word === "it" || word === "its") return !hasSingular(before);
    if (word === "they" || word === "them" || word === "their") return !hasPlural(before) && !hasSingular(before);
    if (word === "same") return !rest.includes("as") && !hasPlural(before) && !names(rest[0]);
    if (word !== "those" && word !== "these") return false;
    const [next, ...more] = rest;
    if (next === undefined || /^(?:are|were|have|do|will|can)$/.test(next)) return !hasPlural(before);
    return !SAYS_WHICH.test(next) && !names(next === "same" ? more[0] : next);
  });
  return [...new Set(found)];
}

// Words that ask, and words that name a part of something but not the thing. "What was the reason?" does not say the reason for what.
const NO_SUBJECT = new Set(`${TIMES} a about all also an and any anything are at be been by can could did do does else explain describe few for from give given had happen happened happens has have how if in is it its kind kinds many may more much of on or other please say so some state tell that the then there these this those to type types us was we were what when where which who why will with would amount cause date dates detail details information number outcome reason reasons result status value`.split(" "));
export function hasNoSubject(text: string): boolean {
  const words = plainWords(text);
  return words !== "" && words.split(" ").every((word) => NO_SUBJECT.has(word));
}

// The words before a text in quotation marks that say that it is the text to show, such as 'the question "Vet on call"', and the words after it that
// say that it is an answer.
const SHOWS = /\b(?:questions?|text|wording|worded|words|labels?|labell?ed)\s*(?:is|are|as|should be|must be|:|,)?\s*$/i;
const IS_ANSWER = /^\s*(?:as|is|for|to be)\s+(?:an?|the|one of the|one)\s+(?:possible\s+)?(?:answer|option|choice)s?\b/i;

const questionsIn = (text: string) => text.split(/(?<=[.!?])\s+/).filter((part) => part.trim().endsWith("?"));
const shownIn = (text: string) =>
  [...text.matchAll(/["“]([^"“”]+)["”]/g)].flatMap(({ 0: all, 1: words, index }) => (!IS_ANSWER.test(text.slice(index + all.length)) && (words!.trim().endsWith("?") || SHOWS.test(text.slice(0, index))) ? [words!] : []));

// The texts that the specification gives for a question: a row of a list of questions, a complete question in the running text, or words in quotation
// marks that are the text to show. Assist keeps them as they are (Nic). They have no Markdown signs. The words of the quote come first, because
// its sentence can also have the text of another question.
export function givenTextsOf({ text, from }: ChecklistItem): string[] {
  if (from === undefined) return [withoutMarkup(text)];
  const [quote, sentence] = [withoutMarkup(from.quote), withoutMarkup(from.sentence)];
  const first = (find: (text: string) => string[]) => (find(quote).length > 0 ? find(quote) : find(sentence));
  return [...new Set([...first(questionsIn), ...first(shownIn)].map((one) => one.trim()))];
}

// The given texts that ask for the fact of the item. The words around a question can also name another question.
export const ownGivenTexts = (item: ChecklistItem): string[] => givenTextsOf(item).filter((text) => item.from === undefined || canBeSame(text, item.text));

// The plain words of each given text, with its note and without it.
export function givenTexts(checklist: Checklist): ReadonlySet<string> {
  return new Set(checklist.sections.flatMap((section) => section.items).flatMap(givenTextsOf).flatMap((text) => [plainWords(text), plainWords(withoutNote(text))]));
}
