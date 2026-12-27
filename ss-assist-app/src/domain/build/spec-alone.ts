import type { Checklist } from "./spec-checklist";
import { plainWords } from "./spec-texts";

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

// The texts that the specification gives as a question: a row of a list of questions, a complete question in the running text, or words in quotation
// marks. Assist keeps them as they are (Nic).
export function givenTexts(checklist: Checklist): ReadonlySet<string> {
  const items = checklist.sections.flatMap((section) => section.items);
  return new Set(items.flatMap(({ text, from }) => (from === undefined ? [text] : [...[from.quote, from.sentence].filter((one) => one.trim().endsWith("?")), ...[...from.sentence.matchAll(/["“]([^"“”]+)["”]/g)].map((match) => match[1]!)])).map(plainWords));
}
