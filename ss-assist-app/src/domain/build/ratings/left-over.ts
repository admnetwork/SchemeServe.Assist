import { hasWords, wordsOf } from "./source-words";

// The words of a price that no rating item uses (slice 12 Part B Task 24). Both price calculations use the same reading, so they agree on a
// price that leaves out "or £30, whichever is greater". So code compares the text with what the item uses.
//
// A number that is left over is always enough for a question. The words below only add the limits that have no number. They are the short
// words of the language for "not", "more than", "if", "also", and "each". This file has no word of a specification.

const SIZES: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, bn: 1e9 };
const COUNTS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

type NumberWord = { text: string; value: number; start: number };

// The numbers of a text with their words, also "£2 million", "£2m", "£500k", and "ten".
export function numberWords(text: string): NumberWord[] {
  const digits = [...text.matchAll(/[£€$]?\s?([0-9](?:[0-9,]*[0-9])?(?:\.[0-9]+)?)\s?(thousand|million|billion|mn|bn|m|k)?(?![a-z0-9])\s?%?/gi)].map((match) => {
    const [all, number, size] = match;
    return { text: all.trim(), value: Math.round(Number(number!.replaceAll(",", "")) * (SIZES[size?.toLowerCase() ?? ""] ?? 1) * 1e6) / 1e6, start: match.index };
  });
  const counts = [...text.matchAll(/[a-z]+/gi)].flatMap((match) => {
    const at = COUNTS.indexOf(match[0].toLowerCase());
    return at === -1 ? [] : [{ text: match[0], value: at + 2, start: match.index }];
  });
  return [...digits, ...counts].sort((a, b) => a.start - b.start);
}

export const sentencesOf = (text: string): string[] => text.split(/(?<=[.;])\s+|\n/).map((one) => one.replace(/^\s*(?:[-*+•]|\(?\d{1,3}[.)])\s+/, "").trim()).filter((one) => one !== "");

const LIMITS = {
  not: /\b(?:not|never|without|except\w*|exclud\w+|only|neither|cannot)\b|\b\w+n['’]t\b/gi,
  compare: /\b(?:greater|greatest|less|lesser|least|lower|lowest|higher|highest|more|most|minimum|maximum|above|below|over|under|up to|capped|subject to|whichever)\b/gi,
  condition: /\b(?:if|when|unless|where|until|provided)\b/gi,
  extra: /\b(?:plus|on top|also|extra|additional|further)\b/gi,
} as const;
export type LimitKind = keyof typeof LIMITS;

// The limiting words of a text. isKnown: the item uses the word, such as "over" for a band that starts at a number.
export function limitWords(text: string, isKnown: (kind: LimitKind, word: string, after: string) => boolean = () => false): string[] {
  return (Object.keys(LIMITS) as LimitKind[])
    .flatMap((kind) => [...text.matchAll(LIMITS[kind])].flatMap((match) => (isKnown(kind, match[0].toLowerCase(), text.slice(match.index + match[0].length)) ? [] : [{ word: match[0], at: match.index }])))
    .sort((a, b) => a.at - b.at)
    .map(({ word }) => word);
}

// "£48 for each vehicle", "£48 a vehicle", and "£48 times the number of vehicles" are not one amount for the policy. A limit for each claim
// says nothing about the price.
const WHOLE = String.raw`(?!(?:policy|policies|year|years|annum|case|quote|client|insured|other|claim|occurrence|event|incident|loss|total|maximum|minimum)\b)`;
const THING = String.raw`${WHOLE}(£[\d,]+|[a-z][a-z-]*)`;
const EACH = [String.raw`\b(?:per|for (?:each|every)|each|every)\s+${THING}`, String.raw`[\d%]\s+an?\s+${THING}`, String.raw`(?:\b(?:times|multiplied by|number of)|[×x*])\s+(?:the\s+)?(?:number\s+of\s+)?${THING}`].map((one) => new RegExp(one, "i"));
export const eachThing = (text: string): string | undefined => EACH.flatMap((one) => one.exec(text)?.[1] ?? [])[0];

// The first form of a word, so that "vehicles" is the word "vehicle".
const stem = (word: string) => word.replace(/ies$/, "y").replace(/(?<=[^s])s$/, "");
export const stemsOf = (text: string): string[] => wordsOf(text).map(stem);
export const namesIt = (text: string, name: string): boolean => hasWords(stemsOf(text), stemsOf(name));
