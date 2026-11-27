import { quoteMatcher } from "./facts";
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

export type CalendarDate = { year: number; month: number; day: number };

// A date in the text: the text as written, and its yyyy-MM-dd form.
export type FoundDate = CalendarDate & { text: string; iso: string };

const DAY_FIRST = /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g;
const ISO = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g;
const YEAR = /(?<![\d/.-])(\d{4})(?![\d/.-])/g;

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

// The one four-digit year in a text with no date, or null.
function parseYear(text: string): { year: number; text: string } | null {
  const found = [...text.matchAll(YEAR)].filter((match) => Number(match[1]) >= 1000);
  if (found.length !== 1) return null;
  return { year: Number(found[0]![1]), text: found[0]![0] };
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

// One option of a choice: its value, which the body sends, and its label, which the person reads.
export type LabelledOption = { value: string; label: string };

// The one option that holds the value. Code reads the label, then the value when the label does not parse. A select
// prompt is left out. Any other option that does not parse refuses the whole set, because code cannot prove that it
// does not hold the value.
export function matchOption(value: number, options: readonly LabelledOption[], calendar: boolean): { ok: true; option: string } | { ok: false; reason: OptionRefusal } {
  const real = options.filter((option) => !isPlaceholder(option.value) && !isPlaceholder(option.label));
  if (real.length === 0) return { ok: false, reason: "options-unparsed" };
  const fits: string[] = [];
  for (const option of real) {
    const range = parseOptionLabel(option.label, calendar) ?? parseOptionLabel(option.value, calendar);
    if (range === null) return { ok: false, reason: "options-unparsed" };
    if (holds(range, value)) fits.push(option.value);
  }
  if (fits.length === 0) return { ok: false, reason: "no-option-fits" };
  if (fits.length > 1) return { ok: false, reason: "many-options-fit" };
  return { ok: true, option: fits[0]! };
}

// True when the question asks a calendar year, such as the year built, and not a count of years.
export function isYearQuestion(text: string | null): boolean {
  if (text === null) return false;
  const plain = text.replace(/<[^>]*>/g, " ");
  if (/\bhow many\b/i.test(plain)) return false;
  return /\b(?:what|which) year\b|\byear (?:of|built|first|when|was|did)\b/i.test(plain);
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
};

export type DeriveRefusal = "value-unparsed" | "not-in-quote" | "after-reference" | OptionRefusal;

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
  const inQuote = quoteMatcher(input.quote);
  let computed: number;
  let note: string;
  if (input.derivation === "age at inception") {
    const born = parseDate(input.value);
    if (born === null) return { ok: false, reason: "value-unparsed" };
    if (!inQuote(born.text)) return { ok: false, reason: "not-in-quote" };
    if (before(reference, born)) return { ok: false, reason: "after-reference" };
    computed = wholeYears(born, reference);
    note = `Age ${computed} ${onText(input.reference)}, from the date of birth.`;
  } else {
    const date = parseDate(input.value);
    const year = date === null ? parseYear(input.value) : null;
    if (date === null && year === null) return { ok: false, reason: "value-unparsed" };
    if (!inQuote(date?.text ?? year!.text)) return { ok: false, reason: "not-in-quote" };
    const from = date === null ? `the year ${year!.year}` : `the date ${date.iso}`;
    if (date !== null ? before(reference, date) : year!.year > reference.year) return { ok: false, reason: "after-reference" };
    if (input.yearQuestion) {
      // A question about a year takes the calendar year itself.
      computed = date?.year ?? year!.year;
      note = `The year ${computed}, from ${from}.`;
    } else {
      // With a year alone, code counts the years from that year to the year of the reference date.
      computed = date !== null ? wholeYears(date, reference) : reference.year - year!.year;
      note = `${computed} ${computed === 1 ? "year" : "years"} ${onText(input.reference)}, from ${from}.`;
    }
  }
  if (input.options === null) return { ok: true, value: String(computed), computed, note };
  const calendar = input.derivation === "years since" && input.yearQuestion;
  const match = matchOption(computed, input.options, calendar);
  return match.ok ? { ok: true, value: match.option, computed, note } : { ok: false, reason: match.reason };
}

// The local date of today as yyyy-MM-dd.
export function todayIso(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
