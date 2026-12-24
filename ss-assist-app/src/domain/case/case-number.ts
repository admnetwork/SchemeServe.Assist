import { STATUS_FORMS } from "./status-forms";

// The case numbers in the words of a person (slice 13 Task 17). A wrong case is worse than a needless question. So code takes only a
// number after the word "case", or a number with the form of a case id in the place of a case: directly after the verb of a status, or at
// the end after "on", "for", or a dash. An amount, a date, or a part of a postcode is no case number.
// Each other number is not clear, and the chat then asks.

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const AMOUNT_WORD = "(?:premium|price|cost|fee|excess|limit|sum insured|value|turnover|income|wages|rent|tax|commission|discount|balance|payment|amount)s?";
const JOIN = "(?: (?:of|is|was|at|to|from|for|about|over|under|only|now))?(?: (?:of|is|was|at|to|from|for|about|over|under|only|now))?";

const BY_WORD = /\bcases?(?: ?(?:id|number|no\b\.?|ref))?(?: is)?[ #:]{1,3}(\d{1,10})(?!\d)/gi;
// Each of these is no case number.
const OTHER = [
  // A word with a letter and a digit: a postcode, "12B", or "1st".
  /(?<![\p{L}\p{N}])(?=\p{N}*\p{L})(?=\p{L}*\p{N})[\p{L}\p{N}]+/gu,
  /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g,
  /\b\d{1,2}:\d{2}\b/g,
  new RegExp(`\\b(?:\\d{1,2} (?:of )?)?${MONTH}\\b(?: \\d{1,2}\\b(?!\\d))?(?:,? \\d{4}\\b)?`, "gi"),
  /\b(?:in|since|from|until|before|after|by|year) (?:19|20)\d{2}\b/gi,
  /[£$€] ?\d[\d,.]*/g,
  new RegExp(`\\b${AMOUNT_WORD}\\b${JOIN} \\d[\\d,.]*`, "gi"),
  /\b\d[\d,.]* ?(?:%|(?:percent|per cent|pounds?|pence|quid|gbp|euros?|eur)\b)/gi,
  /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g,
  /\b\d+\.\d+\b/g,
];
// The form of a case id. A date with no marks, such as 20260501 or 01052026, does not have it.
const DAY = "(?:0[1-9]|[12]\\d|3[01])";
const MONTH_NUMBER = "(?:0[1-9]|1[0-2])";
const ID = `(?!(?:(?:19|20)\\d{2}${MONTH_NUMBER}${DAY}|${DAY}${MONTH_NUMBER}(?:19|20)\\d{2})(?!\\d))(\\d{5,10})(?!\\d)`;
const NO_CASE = `(?:it|this|that|claims?|cover|${AMOUNT_WORD})`;
const IN_PLACE = [
  // "Decline 913377"
  new RegExp(`\\b(?:cancel(?:l?ing)?|declin(?:e|ing)|laps(?:e|ing)|ntu|invit(?:e|ing)) #?${ID}(?! of\\b)`, "giu"),
  // "Put 913377 on cover", "change the status of 913377 to lapsed"
  new RegExp(`\\b(?:put|set|mark|move|change|make) (?:the status of )?#?${ID}(?= (?:back )?(?:(?:to|as|at|in|into) )?(?:${STATUS_FORMS})(?![\\p{L}\\p{N}]))`, "giu"),
  // "We need more info from the broker on 914020", "not taken up - 917004". With "it", the case is another one.
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${STATUS_FORMS})(?![\\p{L}\\p{N}])(?:(?!\\b${NO_CASE}\\b)[^.,;:!?]){0,60}? (?:on|for|[-\\u2013\\u2014]) ?#?${ID}(?=(?:,? (?:please|thanks|thank you))?\\W*(?:[.!?]|$))`, "giu"),
];
const NUMBER = /\d+/g;
// A small number before a word, such as "3 claims". After a status or "number" it can be the case.
const SMALL = /^\d{1,2}$/;
const BEFORE_WORD = /^ \p{L}/u;
const NAMES_NEXT = new RegExp(`(?:${STATUS_FORMS}|\\b(?:number|no\\.?|it is|it's)|#) ?$`, "iu");
const LOOK_BACK = 40;

// The same length, so that each place stays the same.
const blank = (match: string): string => "~".repeat(match.length);

export type CaseNumbers = Readonly<{ clear: ReadonlySet<number>; unclear: ReadonlySet<number> }>;

export function caseNumbers(text: string): CaseNumbers {
  const clear = new Set<number>();
  const take = (match: string, digits = match): string => {
    clear.add(Number(digits));
    return blank(match);
  };
  const flat = text.replace(/\s+/g, " ");
  const named = flat.replace(BY_WORD, (match: string, digits: string) => take(match, digits));
  const rest = OTHER.reduce((left, pattern) => left.replace(pattern, blank), named);
  for (const pattern of IN_PLACE) for (const [, digits] of rest.matchAll(pattern)) clear.add(Number(digits));
  const unclear = new Set<number>();
  for (const { 0: digits, index } of rest.matchAll(NUMBER)) {
    const isCount = SMALL.test(digits) && BEFORE_WORD.test(rest.slice(index + digits.length, index + digits.length + 2)) && !NAMES_NEXT.test(flat.slice(Math.max(0, index - LOOK_BACK), index));
    if (!isCount && !clear.has(Number(digits))) unclear.add(Number(digits));
  }
  return { clear, unclear };
}

// The numbers of some texts together. A number that one text names as a case is clear in each.
export function joinNumbers(parts: readonly CaseNumbers[]): CaseNumbers {
  const clear = new Set(parts.flatMap((part) => [...part.clear]));
  return { clear, unclear: new Set(parts.flatMap((part) => [...part.unclear]).filter((number) => !clear.has(number))) };
}
