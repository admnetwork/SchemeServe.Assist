import { STATUS_FORMS } from "./status-forms";

// The case numbers in the words of a person (slice 13 Task 17). A wrong case is worse than a needless question. So code takes only a
// number after the word "case", or a number with the form of a case id. An amount, a date, or a part of a postcode is no case number.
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
const BY_FORM = /(?<!\d)\d{5,10}(?!\d)/g;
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
  const rest = OTHER.reduce((left, pattern) => left.replace(pattern, blank), named).replace(BY_FORM, (match) => take(match));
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
