import { hasWords, rowCells, wordsOf } from "./source-words";

// The words that each text about a price can have, and that change nothing about the price (slice 12 Part B Task 24). Code takes them out of
// a sentence, with the words that the reading used. Each word that is left goes to the person. So a word that is not in this list costs a
// look of the person, and a word that is here by mistake costs a wrong price. When in doubt, leave the word out.
//
// This file has no word of a specification.

// The first form of a word, so that "vehicles" is the word "vehicle".
const stem = (word: string) => word.replace(/ies$/, "y").replace(/(?<=[^s])s$/, "");
export const stemsOf = (text: string): string[] => wordsOf(text).map(stem);
export const namesIt = (text: string, name: string): boolean => hasWords(stemsOf(text), stemsOf(name));

const GENERAL = new Set(
  stemsOf(`
    a an the and or of for to in on at by with as is are be been was were will shall should must has have had do does
    it its this that these those there their they we us our you your who which then so any all each every per both one s
    premium price cost charge charged rate rated amount fee pay paid payable payment total sum value insured insurance insurer
    cover covered policy policyholder client customer gbp pound sterling percent cent mille
    add added adding addition additional extra plus optional option flat fixed basic base full whole available offered offer
    calculate calculated apply applied applies applicable relevant use used using give given gives get gets set take taken
    year yearly annual annually annum time case quote endorsement thousand million billion
    can buy bought sell sold carry keep receive broker issue arrangement
  `),
);

// For a minimum, these words say which premiums it is for. So "£50, plus any optional covers" is not a minimum of all covers together.
const PARTS = new Set(stemsOf("plus add added adds addition additional extra optional option base basic"));
const OF_COVER = /\beach\b(?!\s+(?:policy|year|case|quote|client)\b)|\b(?:for|each)\s+(?:the\s+|each\s+|any\s+)?covers?\b/gi;
export const minimumWords = (text: string): string[] => [...new Set([...(text.match(/[a-z]+/gi) ?? []).filter((word) => stemsOf(word).some((one) => PARTS.has(one))), ...(text.match(OF_COVER) ?? []).flatMap((words) => words.split(/\s+/))])];

// In a title or a header, these words only say what a part of the specification is, such as "Item | Requirement". In the sentence of a price
// they can change the price, so they are not in GENERAL.
export const HEADING_STEMS: readonly string[] = stemsOf("rating basis default rule rules scheme overview requirement requirements item items cover covers");

// A count has a check of its own, as each other number (left-over.ts).
export const COUNTS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

// The words of a text that are not general and not known. A number has its own check (left-over.ts).
export function contentWords(text: string, known: ReadonlySet<string> = new Set()): string[] {
  const words = text.match(/[a-z0-9]+\*?/gi) ?? [];
  return words.filter((word) => !/^\d/.test(word) && !COUNTS.includes(word.toLowerCase()) && stemsOf(word).every((one) => !GENERAL.has(one) && !known.has(one)));
}

const FREE = /\b(?:included|inclusive|free|nil|no (?:extra |additional )?(?:charge|cost|premium))\b/i;
const FREE_WORDS = new Set(stemsOf("included inclusive free nil no"));

// The words for a price of zero. "Included for a garage in Wales" and "Not included" do not say it for each case. In a row, one cell must
// have these words only. name: the cover, because a sentence names it.
export function isFree(text: string, name = ""): boolean {
  const cells = rowCells(text);
  const parts = cells.length > 1 ? cells.slice(1) : [text];
  const known = new Set([...FREE_WORDS, ...stemsOf(name)]);
  return parts.some((part) => FREE.test(part) && !/\d/.test(part) && contentWords(part, known).length === 0);
}
