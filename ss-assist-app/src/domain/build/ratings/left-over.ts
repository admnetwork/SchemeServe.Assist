import { COUNTS } from "./price-words";


// The words of a price that no rating item uses (slice 12 Part B Task 24). Both price calculations use the same reading, so they agree on a
// price that leaves out "or £30, whichever is greater". So code compares the text with what the item uses.
//
// This file finds the parts of a text that change a price in a known way: a number, a multiplier, a period, and "for each". Each other word
// that is left is also for the person (price-words.ts). This file has no word of a specification.

const SIZES: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, bn: 1e9 };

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

// Each number in words, also one that numberWords gives no value for. "One" is not here, because "one of them" is no number.
const IN_WORDS = new RegExp(String.raw`\b(?:${COUNTS.join("|")}|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|millions?|billions?|thirds?(?![- ]part(?:y|ies)\b)|quarters?|fifths?|tenths?)\b`, "gi");
export const wordNumbers = (text: string): string[] => text.match(IN_WORDS) ?? [];
export const hasAnyNumber = (text: string): boolean => /\d/.test(text) || wordNumbers(text).length > 0;

export const sentencesOf = (text: string): string[] => text.split(/(?<=[.;])\s+|\n/).map((one) => one.replace(/^\s*(?:[-*+•]|\(?\d{1,3}[.)])\s+/, "").trim()).filter((one) => one !== "");

const LIMITS = {
  not: /\b(?:not|never|without|except\w*|exclud\w+|only|neither|cannot)\b|\b\w+n['’]t\b/gi,
  compare: /\b(?:greater|greatest|less|lesser|least|lower|lowest|higher|highest|more|most|minimum|maximum|above|below|over|under|up to|capped|subject to|whichever)\b/gi,
  condition: /\b(?:if|when|unless|where|until|provided)\b/gi,
  extra: /\b(?:plus|on top|also|extra|additional|further)\b/gi,
} as const;

// The limiting words of a text with no price of its own, such as the sentence after a price.
export const limitWords = (text: string): string[] => Object.values(LIMITS).flatMap((pattern) => text.match(pattern) ?? []);

export const hasCompare = (text: string): boolean => (text.match(LIMITS.compare) ?? []).length > 0;

// A limit or a tax changes a price most often, so its text comes first in the list.
const TAXES = /\b(?:ipt|vat|tax(?:es|ed|able|ation)?)\b/i;
export const limitOf = (words: readonly string[]): { isLimit?: true } => (words.some((word) => limitWords(word).length > 0 || TAXES.test(word) || /^up$/i.test(word)) ? { isLimit: true } : {});

// "doubled for jets" and "paid monthly" change the price, and they have no number.
const TIMES = /\b(?:doubl(?:e|es|ed|ing)|twice|thrice|tripl(?:e|es|ed|ing)|trebl(?:e|es|ed|ing)|half|halved?|times|multipl(?:y|ied|ies))\b/gi;
const PERIOD = /\b(?:month|week|quarter|hour|fortnight|day)(?:s|ly)?\b|\bdaily\b/gi;
export const timesWords = (text: string): string[] => text.match(TIMES) ?? [];
export const periodWords = (text: string): string[] => text.match(PERIOD) ?? [];

// "£48 for each vehicle", "£48 a vehicle", and "£48 times the number of vehicles" are not one amount for the policy. A limit for each claim
// says nothing about the price.
const WHOLE = String.raw`(?!(?:policy|policies|year|years|annum|case|quote|client|other|claim|occurrence|event|incident|loss|total|maximum|minimum)\b)`;
const THING = String.raw`${WHOLE}(£[\d,]+|[a-z][a-z-]*)`;
// A premium "for each claim" is not a limit, so here a claim counts.
const PART = String.raw`(?!(?:policy|policies|year|years|annum|case|quote|client|cover|premium)\b)(£[\d,]+|[a-z][a-z-]*)`;
// "for each of the vehicles" is about the vehicles.
const OF_THE = String.raw`(?:of\s+(?:the|its|their|these|those|our|your)\s+)?`;
const EACH_TEXT = String.raw`\b(?:per|for (?:each|every)|each|every)\s+${OF_THE}${THING}`;
const EACH = [EACH_TEXT, String.raw`[\d%]\s+an?\s+${THING}`, String.raw`(?:\b(?:times|multiplied by|number of)|[×x*])\s+(?:the\s+)?(?:number\s+of\s+)?${THING}`].map((one) => new RegExp(one, "i"));
// "for each claim" with its thing, in the full text. "each £1,000" is the unit of a rate.
export const eachParts = (text: string): { words: string; thing: string }[] =>
  [new RegExp(String.raw`\b(?:per|for (?:each|every)|each|every)\s+${OF_THE}${PART}`, "gi"), new RegExp(String.raw`(?<=[\d%]\s+)an?\s+${PART}`, "gi")].flatMap((one) => [...text.matchAll(one)].flatMap(([words, thing]) => (/^£|^(?:gbp|cent|mille|thousand|hundred|new)$/i.test(thing!) ? [] : [{ words, thing: thing! }])));
// "£70 for one insured" says nothing about the price for two of them.
const ONE = /\b(?:one|additional)\s+(?!(?:policy|policies|year|years|annum|case|quote|client|cover|covers|premium|premiums|charge|cost|price|fee|amount|time|payment|or|of|for|and|to|is|in|on|at|with)\b)([a-z][a-z-]*)/gi;
// In a row, "One claim" can be the answer that chooses the row, so there only "for one claim" counts.
export const oneParts = (text: string, isRow: boolean): { words: string; thing: string }[] => [...text.matchAll(ONE)].filter(({ index }) => !isRow || /\bfor\s+(?:an?\s+)?$/i.test(text.slice(0, index))).map(([words, thing]) => ({ words, thing: thing! }));
export const eachThing = (text: string): string | undefined => EACH.flatMap((one) => one.exec(text)?.[1] ?? [])[0];
