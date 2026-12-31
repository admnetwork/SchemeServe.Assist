import { foldWhiteSpace, quoteMatcher } from "./facts";
import { isPlaceholder } from "./set-behaviour";

// Derived values (T9f, Nic, 2026-11-27). Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "Derived values".
// Some facts answer a question only after a calculation: an age from a date of birth, or a number of years from a date
// or a year. The model never computes the number. It gives "needs clarification" with the destination and the name
// of the calculation. Code makes the calculation here, only from a date or a year that the quote of the fact proves,
// and picks the one option that holds the result. In every other case code gives a reason, and the decision stays a
// misfit for Clef and the person.

// The closed set of calculation names. The map-submission schema allows only these.
export const DERIVATIONS = ["age at inception", "years since"] as const;
export type Derivation = (typeof DERIVATIONS)[number];

export function isDerivation(value: unknown): value is Derivation {
  return typeof value === "string" && (DERIVATIONS as readonly string[]).includes(value);
}

// "date" is a calculation of code only: a date question for which the submission gives a part of the date. The model does not
// name it. It asks the person, and code opens the decision on the date question (proposedDate).
export type CodeDerivation = Derivation | "date";
export const NO_FULL_DATE = "The question takes a date, and the submission gives no full date. Enter the date.";

export type CalendarDate = { year: number; month: number; day: number };

// A date in the text: the text as written, and its yyyy-MM-dd form.
export type FoundDate = CalendarDate & { text: string; iso: string };

const DAY_FIRST = /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g;
const ISO = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function isoOf(date: CalendarDate): string {
  return `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}`;
}

function validDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1000 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// The one date in the text, as dd/MM/yyyy, d/M/yyyy, or yyyy-MM-dd. A text with no date, with two dates, or with a
// date that does not exist gives null.
// Assumption (Nic, 2026-11-27): the platform and the brokers are UK, so a date with slashes reads day first. 05/06/1972
// is 5 June 1972, never 6 May 1972.
export function parseDate(text: string): FoundDate | null {
  const found: FoundDate[] = [];
  for (const match of text.matchAll(DAY_FIRST)) {
    const [whole, day, month, year] = match;
    found.push({ year: Number(year), month: Number(month), day: Number(day), text: whole, iso: "" });
  }
  for (const match of text.matchAll(ISO)) {
    const [whole, year, month, day] = match;
    found.push({ year: Number(year), month: Number(month), day: Number(day), text: whole, iso: "" });
  }
  if (found.length !== 1) return null;
  const date = found[0]!;
  if (!validDate(date.year, date.month, date.day)) return null;
  return { ...date, iso: isoOf(date) };
}

// The date or the year that the whole text gives, after a trim, or null (review of T9f). The text must be exactly a
// date in a format that parseDate reads, or exactly a four-digit year. Approximate text, such as "1990s", "c. 1900",
// or "approx 1985", and other text, such as "£1500", give null.
function exactDateOrYear(text: string): { date: FoundDate } | { year: number; text: string } | null {
  const trimmed = text.trim();
  const date = parseDate(trimmed);
  if (date !== null) return date.text === trimmed ? { date } : null;
  if (/^\d{4}$/.test(trimmed) && Number(trimmed) >= 1000) return { year: Number(trimmed), text: trimmed };
  return null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// True when the quote holds the text as a whole date or year (review of T9f). A digit, a currency sign, or a date
// separator next to it, a trailing "s", or a range, means that the quote does not prove it. "£1500", "1990s", "19905",
// and "1990-1995" do not hold 1990 or 1500 as a year.
function quoteHolds(quote: string, text: string): boolean {
  if (!quoteMatcher(quote)(text)) return false;
  const whole = new RegExp(`(?<![\\d/.£$€-])${escapeRegExp(text)}(?![\\d/%-]|[.,]\\d|s\\b)`, "u");
  return whole.test(foldWhiteSpace(quote));
}

function before(a: CalendarDate, b: CalendarDate): boolean {
  return a.year !== b.year ? a.year < b.year : a.month !== b.month ? a.month < b.month : a.day < b.day;
}

// The whole years from a date up to a later date. A year ends on the same day of the same month.
export function wholeYears(from: CalendarDate, to: CalendarDate): number {
  let years = to.year - from.year;
  if (to.month < from.month || (to.month === from.month && to.day < from.day)) years -= 1;
  return years;
}

// The numbers that an option holds: from min to max, with an open end where min or max is null. minOpen and maxOpen
// leave out the bound itself, as "Over 60" leaves out 60.
export type OptionRange = { min: number | null; max: number | null; minOpen: boolean; maxOpen: boolean };

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = /\s*(?:years?|yrs?)(?:\s+old)?$/i;
const SHAPES: { pattern: RegExp; calendar: boolean; range: (a: number, b: number) => OptionRange }[] = [
  { pattern: /^(?:none|nil)$/i, calendar: false, range: () => ({ min: 0, max: 0, minOpen: false, maxOpen: false }) },
  { pattern: new RegExp(`^${NUMBER}$`), calendar: false, range: (a) => ({ min: a, max: a, minOpen: false, maxOpen: false }) },
  { pattern: new RegExp(`^${NUMBER}\\s*(?:-|–|to)\\s*${NUMBER}$`, "i"), calendar: false, range: (a, b) => ({ min: a, max: b, minOpen: false, maxOpen: false }) },
  { pattern: new RegExp(`^${NUMBER}\\s*\\+$`), calendar: false, range: (a) => ({ min: a, max: null, minOpen: false, maxOpen: false }) },
  { pattern: new RegExp(`^(?:over|more than|above)\\s+${NUMBER}$`, "i"), calendar: false, range: (a) => ({ min: a, max: null, minOpen: true, maxOpen: false }) },
  { pattern: new RegExp(`^(?:under|less than|below)\\s+${NUMBER}$`, "i"), calendar: false, range: (a) => ({ min: null, max: a, minOpen: false, maxOpen: true }) },
  // Pre and Post name a calendar year, so they parse only for a question about a year.
  { pattern: /^(?:pre|before)\s+(\d{4})$/i, calendar: true, range: (a) => ({ min: null, max: a, minOpen: false, maxOpen: true }) },
  { pattern: /^(?:post|after)\s+(\d{4})$/i, calendar: true, range: (a) => ({ min: a, max: null, minOpen: true, maxOpen: false }) },
];

// The range of an option label, or null when the label has no shape that code knows. calendar is true for a question
// about a year: only then do Pre and Post parse.
export function parseOptionLabel(label: string, calendar: boolean): OptionRange | null {
  const text = label.trim().replace(/\s+/g, " ").replace(UNIT, "");
  if (text === "") return null;
  for (const shape of SHAPES) {
    if (shape.calendar && !calendar) continue;
    const match = shape.pattern.exec(text);
    if (match === null) continue;
    const range = shape.range(Number(match[1]), Number(match[2]));
    if (range.min !== null && range.max !== null && range.min > range.max) return null;
    return range;
  }
  return null;
}

function holds(range: OptionRange, value: number): boolean {
  if (range.min !== null && (range.minOpen ? value <= range.min : value < range.min)) return false;
  if (range.max !== null && (range.maxOpen ? value >= range.max : value > range.max)) return false;
  return true;
}

export type OptionRefusal = "options-unparsed" | "no-option-fits" | "many-options-fit";

// True when the number is a four-digit calendar year.
function isFourDigitYear(value: number): boolean {
  return Number.isInteger(value) && value >= 1000 && value <= 9999;
}

// True when each bound of the range has the kind that the mode needs (review of T9f). In calendar mode, each bound
// must be a four-digit year, so "0-10 years" refuses. A count of years never reaches 1000, so in count mode a
// four-digit bound names a calendar year and refuses.
function boundsFit(range: OptionRange, calendar: boolean): boolean {
  return [range.min, range.max].every((bound) => bound === null || isFourDigitYear(bound) === calendar);
}

// One option of a choice: its value, which the body sends, and its label, which the person reads.
export type LabelledOption = { value: string; label: string };

// The one option that holds the value. Code reads only the label. The value of an option is often a code, so code
// never reads it in place of the label (review of T9f). A select prompt is left out. Any other option whose label does
// not parse, or whose bounds do not fit the mode, refuses the whole set, because code cannot prove that it does not
// hold the value.
// Task 9p (Nic, 2026-11-30): when exactly two options hold the value, one an exact number N and one "N+" with the
// same N, the exact number wins. So "N+" takes only the values above N. Any other overlap refuses.
export function matchOption(value: number, options: readonly LabelledOption[], calendar: boolean): { ok: true; option: string } | { ok: false; reason: OptionRefusal } {
  const real = options.filter((option) => !isPlaceholder(option.value) && !isPlaceholder(option.label));
  if (real.length === 0) return { ok: false, reason: "options-unparsed" };
  const fits: { value: string; range: OptionRange }[] = [];
  for (const option of real) {
    const range = parseOptionLabel(option.label, calendar);
    if (range === null || !boundsFit(range, calendar)) return { ok: false, reason: "options-unparsed" };
    if (holds(range, value)) fits.push({ value: option.value, range });
  }
  if (fits.length === 0) return { ok: false, reason: "no-option-fits" };
  if (fits.length === 2) {
    const exact = fits.find(({ range }) => range.min === value && range.max === value);
    const plus = fits.find(({ range }) => range.min === value && range.max === null && !range.minOpen);
    if (exact !== undefined && plus !== undefined) return { ok: true, option: exact.value };
  }
  if (fits.length > 1) return { ok: false, reason: "many-options-fit" };
  return { ok: true, option: fits[0]!.value };
}

// True when the question asks a calendar year, such as the year built, and not a count of years.
export function isYearQuestion(text: string | null): boolean {
  if (text === null) return false;
  const plain = text.replace(/<[^>]*>/g, " ");
  if (/\bhow many\b/i.test(plain)) return false;
  return /\b(?:what|which) year\b|\byear (?:of|built|first|when|was|did)\b/i.test(plain);
}

// True when the question asks about a previous place of the business (Task 9r, sub-task 2, Nic, 2026-11-30). Code
// derived the years at a previous address from the year that the business started, so code now works out no value for
// such a question. A word for an earlier place (previous, former, prior, last, old, earlier, previously) stands before
// a noun for a place (address, premises, location, site, place of business, pub, property, shop, unit), with at most
// two words between them, or "previously" follows the noun. Code decodes HTML entities and splits a camelCase name
// first (review R3).
const EARLIER = String.raw`(?:previous|former|formerly|prior|last|old|earlier|previously\s+traded|previously|moved\s+from|relocated)`;
const PLACE = String.raw`(?:address(?:es)?|premises|locations?|sites?|place\s+of\s+business|pubs?|propert(?:y|ies)|shops?|units?)`;
const PREVIOUS_PLACE = new RegExp(String.raw`\b${EARLIER}\s+(?:[\p{L}'-]+\s+){0,2}?${PLACE}\b|\b${PLACE}\s+(?:[\p{L}'-]+\s+){0,2}?(?:previously|formerly)\b`, "iu");
const NAMED_ENTITIES: Readonly<Record<string, string>> = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "’", lsquo: "‘" };

function plainQuestion(text: string): string {
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x([0-9a-f]+);/giu, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_match, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&([a-z]+);/giu, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/\s+/gu, " ");
}

export function isPreviousAddressQuestion(text: string | null): boolean {
  if (text === null) return false;
  return PREVIOUS_PLACE.test(plainQuestion(text));
}

// The date that code counts to: the inception date, or today when no inception date is known.
export type ReferenceDate = { date: string; source: "inception" | "today" };

export type DeriveInput = {
  derivation: Derivation;
  // The fact value as the fact writes it.
  value: string;
  // The quote of the fact. Code computes only from a date or a year that the quote holds.
  quote: string;
  reference: ReferenceDate;
  // The options of a choice question, or null for a number question.
  options: readonly LabelledOption[] | null;
  // True when the question asks a calendar year (isYearQuestion).
  yearQuestion: boolean;
  // True when the question asks about a previous address (isPreviousAddressQuestion). Code then refuses (Task 9r).
  previousAddress?: boolean;
};

// year-without-inception: a count from a year alone needs the inception year (review of Task 9p). Today is not used.
// previous-address: the question asks about a previous address, and the facts of the submission are about this address
// or the business (Task 9r).
export type DeriveRefusal = "value-unparsed" | "not-in-quote" | "after-reference" | "year-without-inception" | "previous-address" | OptionRefusal;

// value is the option value, or the number for a number question. computed is the age, the years, or the year.
export type DeriveResult = { ok: true; value: string; computed: number; note: string } | { ok: false; reason: DeriveRefusal };

// True when the text is a yyyy-MM-dd date that exists.
export function isCalendarIso(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return match !== null && validDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function readIso(text: string): CalendarDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null || !validDate(Number(match[1]), Number(match[2]), Number(match[3]))) throw new Error("The reference date must be a yyyy-MM-dd date.");
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function onText(reference: ReferenceDate): string {
  return reference.source === "today" ? `on ${reference.date}, today, because no inception date is known` : `on ${reference.date}`;
}

// Make the calculation, and pick the option that holds the result.
export function derive(input: DeriveInput): DeriveResult {
  const reference = readIso(input.reference.date);
  if (input.previousAddress === true) return { ok: false, reason: "previous-address" };
  let computed: number;
  let note: string;
  if (input.derivation === "age at inception") {
    const born = parseDate(input.value);
    if (born === null) return { ok: false, reason: "value-unparsed" };
    if (!quoteHolds(input.quote, born.text)) return { ok: false, reason: "not-in-quote" };
    if (before(reference, born)) return { ok: false, reason: "after-reference" };
    computed = wholeYears(born, reference);
    note = `Age ${computed} ${onText(input.reference)}, from the date of birth.`;
  } else {
    const exact = exactDateOrYear(input.value);
    if (exact === null) return { ok: false, reason: "value-unparsed" };
    const date = "date" in exact ? exact.date : null;
    const { year, text } = "date" in exact ? exact.date : exact;
    if (!quoteHolds(input.quote, text)) return { ok: false, reason: "not-in-quote" };
    const from = date === null ? `the year ${year}` : `the date ${date.iso}`;
    if (date !== null ? before(reference, date) : year > reference.year) return { ok: false, reason: "after-reference" };
    if (input.yearQuestion) {
      // A question about a year takes the calendar year itself.
      computed = year;
      note = `The year ${computed}, from ${from}.`;
    } else if (date !== null) {
      computed = wholeYears(date, reference);
      note = `${computed} ${computed === 1 ? "year" : "years"} ${onText(input.reference)}, from ${from}.`;
    } else {
      // With a year alone, code uses the underwriter convention: the inception year less the year (Nic, 2026-11-30,
      // Task 9p). This replaces the year-only-on-edge refusal of the review of T9f. With no inception date, code
      // refuses, and the decision stays a misfit (review of Task 9p).
      if (input.reference.source !== "inception") return { ok: false, reason: "year-without-inception" };
      computed = reference.year - year;
      note = `${computed} ${computed === 1 ? "year" : "years"} ${onText(input.reference)}, from ${from}: ${reference.year} less ${year}, the underwriter convention for a year alone.`;
    }
  }
  if (input.options === null) return { ok: true, value: String(computed), computed, note };
  const calendar = input.derivation === "years since" && input.yearQuestion;
  const match = matchOption(computed, input.options, calendar);
  if (!match.ok) return { ok: false, reason: match.reason };
  return { ok: true, value: match.option, computed, note };
}

// A fact as previousAddressYears reads it: its label, its value, and its quote pieces.
export type YearFact = { id: string; label: string; value: string; quote: string; quoteParts?: readonly string[] };

// The start of the business: established, started, or trading since (Task 9t). Review O1 removed incorporated: a
// company can be incorporated before it trades.
const BUSINESS_START = /\b(?:established|started|trading\s+since)\b/iu;
// This place of the business: this address, these premises, or this location (Task 9t).
const THIS_PLACE = /\b(?:this|these)\s+(?:address|premises|location)\b/iu;
// Any noun for a place. A label of the start of the business names no place.
const ANY_PLACE = new RegExp(String.raw`\b${PLACE}\b`, "iu");

// The quote pieces of a fact as one text, with white space folded.
function quoteText(fact: YearFact): string {
  const pieces = fact.quoteParts !== undefined && fact.quoteParts.length > 0 ? fact.quoteParts : [fact.quote];
  return foldWhiteSpace(pieces.join(" "));
}

// The four-digit year that the fact value is, after a trim, when the quote pieces of the fact hold exactly one
// four-digit number, and it is that year, as a whole token (review R2 of Task 9t). A range such as "2019 - 2023", or
// two years, refuses.
function provenYear(fact: YearFact): number | null {
  const value = fact.value.trim();
  if (!/^\d{4}$/u.test(value) || Number(value) < 1000) return null;
  const pieces = fact.quoteParts !== undefined && fact.quoteParts.length > 0 ? fact.quoteParts : [fact.quote];
  const found = pieces.flatMap((piece) => [...piece.matchAll(/(?<!\d)\d{4}(?!\d)/gu)].map((match) => match[0]));
  if (found.length !== 1 || found[0] !== value) return null;
  return pieces.some((piece) => quoteHolds(piece, value)) ? Number(value) : null;
}

// 0 years at a previous address, proven by code (Task 9t, sub-task 1, Nic, 2026-11-30). When the business started at
// this address in the year that it started, it traded at no previous address. The model does not infer it (review R4
// of Task 9r). The proof reads the quotes, never the labels of the model (review R2 of Task 9t). Code gives 0, or the
// option that holds 0, only when all of these are true:
// - the quote of a fact names the start of the business (established, started, trading since) and no place;
// - the quote of another fact names the start and this address, these premises, or this location;
// - the quotes of these facts are not one span: no quote holds another;
// - the quote pieces of each such fact hold exactly one four-digit year, the fact value, and all these years are equal;
// - no fact has a quote or a label about a previous place (isPreviousAddressQuestion);
// - each fact of the decision is one of these facts.
// In every other case code refuses with previous-address, and the person answers the question. The note names the
// facts by their labels, so that the person can find them in the review.
export function previousAddressYears(input: { facts: readonly YearFact[]; factIds: readonly string[]; options: readonly LabelledOption[] | null }): DeriveResult {
  const refuse: DeriveResult = { ok: false, reason: "previous-address" };
  const starts: YearFact[] = [];
  const here: YearFact[] = [];
  for (const fact of input.facts) {
    const quote = quoteText(fact);
    if (isPreviousAddressQuestion(foldWhiteSpace(fact.label)) || isPreviousAddressQuestion(quote)) return refuse;
    if (!BUSINESS_START.test(quote)) continue;
    if (THIS_PLACE.test(quote)) here.push(fact);
    else if (!ANY_PLACE.test(quote)) starts.push(fact);
  }
  if (starts.length === 0 || here.length === 0) return refuse;
  const used = [...starts, ...here];
  if (!input.factIds.every((id) => used.some((fact) => fact.id === id))) return refuse;
  for (const a of starts) {
    for (const b of here) {
      const [qa, qb] = [quoteText(a).toLowerCase(), quoteText(b).toLowerCase()];
      if (qa.includes(qb) || qb.includes(qa)) return refuse;
    }
  }
  const years = new Set<number>();
  for (const fact of used) {
    const year = provenYear(fact);
    if (year === null) return refuse;
    years.add(year);
  }
  if (years.size !== 1) return refuse;
  const [year] = [...years];
  const note = `0 years at a previous address: the fact "${foldWhiteSpace(starts[0]!.label)}" and the fact "${foldWhiteSpace(here[0]!.label)}" both give the year ${year}.`;
  if (input.options === null) return { ok: true, value: "0", computed: 0, note };
  const match = matchOption(0, input.options, false);
  if (!match.ok) return { ok: false, reason: match.reason };
  return { ok: true, value: match.option, computed: 0, note };
}

// True when the question asks a count of years: it names years, and it does not ask a calendar year (review R1 of
// Task 9t). "What year did you leave your previous premises?" and "Annual rent at previous premises" are not counts.
export function asksYearCount(text: string | null): boolean {
  if (text === null || isYearQuestion(text)) return false;
  return /\byears?\b/iu.test(plainQuestion(text));
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// A month and a year with no day, such as "November 2021", "Nov 2021", or "11/2021".
const MONTH_YEAR = /(?<![\p{L}\d/.-])(?:(\p{L}{3,9})\.?\s+|(\d{1,2})\/)(\d{4})(?![\d/-])/gu;
// A day beside the month: then the text has a full date, and the month alone does not say it.
const DAY_BEFORE = /\d(?:st|nd|rd|th)?(?:\s+of)?\s+\p{L}{3,9}\.?\s+\d{4}/iu;
// A word right before the month that makes it a limit or an end of a range, and not the date itself.
const LIMIT_BEFORE = /(?:\b(?:before|since|after|between|until|till|from|by|to|and|or|prior)|(?:\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}*)\s*[-–])\s*$/iu;
// The same right after the year, such as "November 2021 to 2023" or "November 2021 or earlier".
const LIMIT_AFTER = /^\s*(?:[-–]|(?:to|or|and|until|till|onwards?)\b)/iu;
const WITHIN_YEARS = /\b(?:within|in|during)\s+(?:the\s+)?(?:last|past|previous)\s+(\d{1,2})\s+(?:years?|yrs?)\b/giu;
// Any year or date in digits. Beside a period, the submission says more than the period.
const YEAR_OR_DATE = /(?<!\d)\d{4}(?!\d)|\d{1,2}[/.-]\d{1,2}[/.-]\d{2}/u;
const NOT = /\b(?:not|never|unknown)\b|n['’]t\b/iu;
const NO = /\b(?:no|none)\b/iu;
const EARLIEST_YEAR = 1900;

// The words around a place of the quote, up to the end of the cell, the sentence, or the bracket.
function clauseAt(quote: string, index: number): string {
  const ends = /[|?:;()]|\.(?=\s|$)/gu;
  let start = 0;
  for (const match of quote.matchAll(ends)) {
    if (match.index >= index) return quote.slice(start, match.index);
    start = match.index + 1;
  }
  return quote.slice(start);
}

function monthOf(word: string | undefined, digits: string | undefined): number | null {
  if (digits !== undefined) return Number(digits) >= 1 && Number(digits) <= 12 ? Number(digits) : null;
  const name = (word ?? "").toLowerCase();
  const at = MONTHS.findIndex((month) => month === name || month.slice(0, 3) === name || (month === "september" && name === "sept"));
  return at === -1 ? null : at + 1;
}

// The date that code offers for a date question when the submission gives a part of the date only (Nic, 2026-12-31), or null.
// - One month and year with no day gives the first day of the month.
// - A Yes to a statement "within the last 5 years" gives the middle of that time, counted back from the reference date.
// The offer is never the answer by itself: the person accepts it, and the note says what the submission gives. The quote must
// prove the text. A No, a denial, a limit such as "before May 2022", a range, a full date, a date after the reference date,
// two months, or two periods gives no offer.
export function proposedDate(input: { value: string; quote: string; reference: ReferenceDate }): { value: string; note: string } | null {
  const reference = readIso(input.reference.date);
  // The bold marks of a transcript stand between words, so they go before the checks.
  const quote = foldWhiteSpace(input.quote.replace(/\*/gu, " "));
  if (/^no\b/iu.test(input.value.trim()) || /\|[\s*]*no[\s*|.]*$/iu.test(quote) || NOT.test(quote)) return null;
  const months = [...quote.matchAll(MONTH_YEAR)].flatMap((match) => {
    const month = monthOf(match[1], match[2]);
    return month === null ? [] : [{ month, year: Number(match[3]), text: match[0].trim(), index: match.index, end: match.index + match[0].length }];
  });
  if (months.length > 0) {
    const { month, year, text, index, end } = months[0]!;
    if (months.length > 1 || parseDate(quote) !== null || DAY_BEFORE.test(quote)) return null;
    if (LIMIT_BEFORE.test(quote.slice(0, index)) || LIMIT_AFTER.test(quote.slice(end)) || NO.test(clauseAt(quote, index)) || year < EARLIEST_YEAR) return null;
    const date = { year, month, day: 1 };
    if (before(reference, date)) return null;
    return { value: isoOf(date), note: `The submission gives ${text} with no day. Assist offers the first day of the month.` };
  }
  const periods = [...quote.matchAll(WITHIN_YEARS)];
  if (periods.length !== 1 || !/^yes\b/iu.test(input.value.trim()) || YEAR_OR_DATE.test(quote)) return null;
  const [text, digits] = periods[0]!;
  const years = Number(digits);
  if (years < 1 || NO.test(clauseAt(quote, periods[0]!.index))) return null;
  const back = new Date(Date.UTC(reference.year, reference.month - 1 - years * 6, 1));
  const last = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate();
  const date = { year: back.getUTCFullYear(), month: back.getUTCMonth() + 1, day: Math.min(reference.day, last) };
  return { value: isoOf(date), note: `The submission says "${text}" and gives no date. Assist offers the middle of that time, counted back from ${input.reference.date}.` };
}

// The local date of today as yyyy-MM-dd.
export function todayIso(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
