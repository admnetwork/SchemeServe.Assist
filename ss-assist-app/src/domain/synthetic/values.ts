import { isYearQuestion, asksYearCount } from "../ingest/derived";
import { foldOption } from "../ingest/long-lists";
import { lookupIdOf } from "../ingest/manual-rows";
import { matchAnswer, upper, type Match } from "../ingest/rule-match";
import { isPlaceholder, type QuoteScope } from "../ingest/set-behaviour";
import { isNumberControl } from "../ingest/check-mapping";
import type { ControlType } from "../question-set/control-types";
import type { Rule } from "../question-set/types";
import { hasRealContact, hasRealEmail, isMadeUpEmail, madeUpCompany, madeUpPerson, madeUpPlace, SORT_CODES, TITLES } from "./people";
import { between, seededRandom, shuffled, type Random } from "./scenario";

// One valid value for one answer name of a question. Code makes candidates for the type, and keeps the first one that
// the limits of the question and the validators of its page accept.
// Source: ../SchemeServe.Core at 8274e3ec7. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs. RES is
// SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs.

export const UNFILLED_TEXT = {
  "lookup-not-read": "Assist did not load the data lookup of the question.",
  "no-option": "The question has no option that a quote accepts.",
  pattern: "The answer must match a pattern, and no made-up value matches it.",
  validator: "No made-up value obeys the validators of the question.",
  "rule-not-read": "A validator of the question reads data that Assist cannot check.",
  "date-range": "The date limits of the question leave no date.",
  file: "The question needs a file.",
  password: "Assist does not make a password.",
  "outside-service": "The answer comes from a service outside the question set.",
  "set-by-scheme": "The person cannot change the question, and it has no default.",
  "bad-default": "The person cannot change the question, and its default is not valid.",
  "no-known-value": "Assist does not know the form of the answer for this question type.",
  "in-play-unknown": "Assist cannot tell if the question is in play.",
  "fixed-answer": "The fixed answer is not valid.",
  "register-number": "The number can belong to a real person or company.",
  "real-contact": "The only possible answer holds an email or a phone number that can be real.",
  "too-few-rows": "The table has fewer rows than the check of Core needs for these columns.",
  "row-name": 'The name of the question has "_Row" in it, so Core reads its answers as rows of the table. Change the name in the scheme.',
  refused: "The check of the answers refused each value.",
} as const;
export type UnfilledReason = keyof typeof UNFILLED_TEXT;

export type NoValue = { reason: UnfilledReason; detail: string | null };

// The types that never take an answer in the form.
export const NO_ANSWER_TYPES: readonly ControlType[] = ["Title", "SmallTitle", "Total", "TotalLoad", "TotalDiscount", "Spacer", "Table", "TableControl", "MultiPage", "DownloadDocument"];

const NOT_FILLED: Readonly<Partial<Record<ControlType, UnfilledReason>>> = {
  FileUpload: "file",
  "Client.EmailAndPassword": "password",
  ePostcode_Address_Lookup: "outside-service",
  DvlaLookup: "outside-service",
  DataLookupCascade: "outside-service",
  PostcodePerilsData: "outside-service",
  ApiCallback: "outside-service",
  // No source in this repo gives the value that the form of the platform stores for these types. Core's check accepts any
  // text for TermChoice, so a valid check does not prove a value.
  TermChoice: "no-known-value",
  PaymentOption: "no-known-value",
  PrivacyTermsConditions: "no-known-value",
  Spacer: "no-known-value",
  Table: "no-known-value",
  DownloadDocument: "no-known-value",
};

export const LOOKUP_TYPES: readonly ControlType[] = ["FileLookup", "TextValidationFromLookup"];
export const DATE_TYPES: readonly ControlType[] = ["DatePicker", "InceptionDate", "ExpiryDate", "Client.DOB"];
const MORE_NUMBER_TYPES: readonly ControlType[] = ["InitialPaymentAmount", "FreeTrialMonths"];

// The date limits of a question or a column.
type DateLimits = { minDays?: number; maxDays?: number; minMonths?: number; maxMonths?: number; minYears?: number; maxYears?: number };

// One answer name to fill.
export type ValueRequest = {
  // The answer name with the part and the row, and the same name without the row.
  name: string;
  baseName: string;
  part: string | null;
  type: ControlType | null;
  required: boolean;
  readOnly: boolean;
  // The words of the question and its form name.
  words: string;
  text: string | null;
  // The options of a list, or null for a question with no list.
  options: readonly string[] | null;
  lookupId: string | null;
  maxLength: number;
  limits: readonly DateLimits[];
  // The default as the body sends it, or null.
  fallback: string | null;
  // The key of the made-up person of the question. Two questions with one key name the same person.
  personKey: string;
};

export type ValueContext = {
  seed: string;
  today: string;
  now: Date;
  lookups: ReadonlyMap<string, readonly string[]>;
  // The rules of the page validators, by the folded name that each rule tests.
  rules: ReadonlyMap<string, readonly Rule[]>;
  // The start date of the cover in the answers.
  inception: () => string;
};

// ---- Dates ----

export function isDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match !== null && match[1] !== "0000" && addDays(value, 0) === value;
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! + days));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

// AddMonths of .NET: the last day of a shorter month takes the place of a day that the month does not have.
export function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(year!, month! + months, 0)).getUTCDate();
  return new Date(Date.UTC(year!, month! - 1 + months, Math.min(day!, last))).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

const latest = (dates: readonly string[]) => [...dates].sort().at(-1)!;
const earliest = (dates: readonly string[]) => [...dates].sort()[0]!;

// The first and the last date that the limits permit, or null for no limit (VD:535-600, DateLimit.cs). Core compares
// with the time of the check, so the range leaves out the day of each limit.
function dateWindow(limits: readonly DateLimits[], today: string): { first: string | null; last: string | null } {
  const at = (sign: 1 | -1, days = 0, months = 0, years = 0) => addDays(addMonths(addMonths(today, sign * 12 * years), sign * months), sign * days);
  const mins = limits.filter((limit) => (limit.minDays ?? 0) > 0 || (limit.minMonths ?? 0) > 0 || (limit.minYears ?? 0) > 0);
  const maxs = limits.filter((limit) => (limit.maxDays ?? 0) > 0 || (limit.maxMonths ?? 0) > 0 || (limit.maxYears ?? 0) > 0);
  return {
    first: mins.length === 0 ? null : latest(mins.map((limit) => addDays(at(-1, limit.minDays, limit.minMonths, limit.minYears), 1))),
    last: maxs.length === 0 ? null : earliest(maxs.map((limit) => addDays(at(1, limit.maxDays, limit.maxMonths, limit.maxYears), -1))),
  };
}

function dateCandidates(random: Random, request: ValueRequest, context: ValueContext, tests: readonly string[]): string[] {
  const { today } = context;
  const birth = request.type === "Client.DOB" || /\bbirth\b|\bdob\b/i.test(request.words);
  let first = addDays(today, -365);
  let last = today;
  const fromCover: string[] = [];
  if (birth) {
    first = addMonths(today, -70 * 12);
    last = addMonths(today, -25 * 12);
  } else if (request.type === "InceptionDate") {
    first = today;
    last = addDays(today, 30);
  } else if (request.type === "ExpiryDate") {
    const start = context.inception();
    fromCover.push(addDays(addMonths(start, 12), -1));
    first = addDays(start, 1);
    last = addMonths(start, 12);
  }
  const limit = dateWindow(request.limits, today);
  if (limit.first !== null) first = latest([first, limit.first]);
  if (limit.last !== null) last = request.type === "DatePicker" && !birth ? limit.last : earliest([last, limit.last]);
  if (last < first) [first, last] = [limit.first ?? limit.last ?? first, limit.last ?? limit.first ?? last];
  const drawn = last < first ? [] : Array.from({ length: 6 }, () => addDays(first, between(random, 0, daysBetween(first, last))));
  const near = tests.filter(isDate).flatMap((test) => [addDays(test, between(random, 1, 60)), addDays(test, -between(random, 1, 60)), addDays(test, 1), addDays(test, -1), test]);
  return [...fromCover, ...drawn, ...near].filter((date) => (limit.first === null || date >= limit.first) && (limit.last === null || date <= limit.last));
}

// The date limits of Core on one value. Core reads an empty date as the year 1 (RES:193-216), so an empty date fails a
// minimum limit. A date within one day of a limit depends on the time of the check.
export function dateLimit(value: string, limits: DateLimits, today: string): Match {
  const { first, last } = dateWindow([limits], today);
  if (value === "") return first === null ? MATCH.yes : MATCH.no;
  if (first === null && last === null) return MATCH.yes;
  if (!isDate(value)) return { known: false, reason: "Code reads only a date as yyyy-MM-dd." };
  if ((first === null || value >= first) && (last === null || value <= last)) return MATCH.yes;
  const isNear = (first !== null && value === addDays(first, -1)) || (last !== null && value === addDays(last, 1));
  return isNear ? { known: false, reason: "The date is on the limit, so the time of the check decides." } : MATCH.no;
}

// ---- Numbers ----

const plain = (value: number) => String(Number(value.toFixed(4)));

function numberCandidates(random: Random, request: ValueRequest, context: ValueContext, tests: readonly string[]): string[] {
  const year = Number(context.today.slice(0, 4));
  const draw = (): number => {
    if (isYearQuestion(request.text)) return year - between(random, 1, 60);
    if (asksYearCount(request.text)) return between(random, 1, 20);
    if (request.type === "Money" || request.type === "InitialPaymentAmount") return between(random, 1, 500) * 1000;
    if (request.type === "Percentage") return between(random, 1, 100);
    if (request.type === "FreeTrialMonths") return between(random, 1, 3);
    return between(random, 1, 20);
  };
  const bounds = [...new Set(tests.map((test) => Number(test.replace(/,/g, ""))).filter((value) => Number.isFinite(value) && Math.abs(value) < 1e12))].sort((a, b) => a - b);
  const middles = bounds.slice(1).map((bound, index) => (bound + bounds[index]!) / 2);
  return [
    ...Array.from({ length: 6 }, draw),
    ...middles.map(Math.round),
    ...bounds.flatMap((bound) => [bound + 1, bound - 1, bound, bound * 2, bound + 0.5, bound - 0.5]),
    ...middles,
  ].map(plain);
}

// ---- Texts ----

type TextKind = "email" | "phone" | "mobile" | "postcode" | "firstName" | "surname" | "person" | "company" | "address" | "description" | "title" | "count" | "birth" | "sortCode" | "register" | "other";

// The words of a number that a register or a bank gives, such as "Company registration number" and "VAT No".
const REGISTERS = String.raw`\b(?:company|companies house|charity|charity commission|vat|tax|paye|fca|firm|registration|registered|national insurance|ni|nhs|passport|licen[cs]e|bank|account|card|policy)`;
const REGISTER_NUMBER = new RegExp(
  [
    String.raw`${REGISTERS}(?:[\s./#-]+\w+){0,3}?[\s./#-]+(?:number(?!\s+of\b)|ref(?:erence)?\b)`,
    String.raw`${REGISTERS}(?:[\s./#-]+(?:reg|registration|registered|house|account|policy))*[\s./#-]+nos?\b`,
    String.raw`\b(?:vrn|utr|frn|crn|nino|iban)\b`,
  ].join("|"),
  "i",
);
// The words that suggest such a number in a text question only. A number question can ask an amount without VAT.
const REGISTER_WORDS = /\bvat\b|\b(?:company|charity|business|firm)[\s./#-]+reg(?:istration)?\b/i;

function textKind({ type, words }: ValueRequest): TextKind {
  switch (type) {
    case "Client.CompanyName":
      return "company";
    case "Client.BusinessDescription":
      return "description";
    case "Client.Phone":
      return "phone";
    case "Client.MobilePhone":
      return "mobile";
    case "Postcode":
      return "postcode";
    default:
  }
  if (/\be-? ?mail\b/i.test(words)) return "email";
  if (/\bmobile\b/i.test(words)) return "mobile";
  if (/\bdate of birth\b|\bbirth ?date\b|\bdob\b/i.test(words)) return "birth";
  if (/\bsort ?code\b/i.test(words)) return "sortCode";
  if (/\b(?:tele)?phone\b|\bfax\b|\bcontact (?:number|no)\b/i.test(words)) return "phone";
  if (/\bpost ?code\b/i.test(words)) return "postcode";
  if (REGISTER_NUMBER.test(words)) return "register";
  if (/\bsurname\b|\blast name\b/i.test(words)) return "surname";
  if (/\bfirst name\b|\bforename\b/i.test(words)) return "firstName";
  if (/\baddress\b/i.test(words)) return "address";
  if (/\btitle\s*\d*\s*$/i.test(words) && !/\bjob\b/i.test(words)) return "title";
  if (/\bnumber of\b|\bhow many\b/i.test(words)) return "count";
  if (/\b(?:contact|full|director|proposer|insured|client|policyholder|driver|employee|person)(?:'?s)? name\b/i.test(words)) return "person";
  if (/\bnames?\b/i.test(words)) return "company";
  return type !== "Number" && REGISTER_WORDS.test(words) ? "register" : "other";
}

const ALL_DIGITS = Array.from({ length: 10 }, (_, index) => index + 1);

function textCandidates(random: Random, request: ValueRequest, context: ValueContext, rules: readonly Rule[]): string[] {
  const person = () => madeUpPerson(seededRandom(`${context.seed}|person|${request.personKey}`));
  const place = () => madeUpPlace(seededRandom(`${context.seed}|place|${request.personKey}`));
  const company = () => madeUpCompany(seededRandom(`${context.seed}|company|${request.type?.startsWith("Client.") ? "main" : request.name}`));
  const withAndWithoutSpace = (value: string) => [value, value.replace(/ /g, "")];
  switch (textKind(request)) {
    case "email":
      return [person().email];
    case "phone":
      return [...withAndWithoutSpace(person().phone), ...withAndWithoutSpace(person().mobile)];
    case "mobile":
      return withAndWithoutSpace(person().mobile);
    case "postcode":
      return withAndWithoutSpace(place().postcode);
    case "birth": {
      const dates = dateCandidates(random, { ...request, type: "Client.DOB" }, context, rules.map((rule) => rule.testValue ?? ""));
      return [...dates, ...dates.map((date) => date.split("-").reverse().join("/"))];
    }
    case "sortCode":
      return [...SORT_CODES];
    case "firstName":
      return [person().firstName];
    case "surname":
      return [person().surname];
    case "person":
      return [`${person().firstName} ${person().surname}`];
    case "address": {
      const { line1, town, postcode } = place();
      return [`${line1}, ${town}, ${postcode}`, line1];
    }
    case "description":
      return [company().description];
    default:
  }
  // The words only suggest these kinds, so the validators of the question count too.
  const kind = textKind(request);
  const first =
    kind === "company" ? [company().name, company().name.replace(/ Ltd$/, "")] : kind === "title" ? shuffled(random, TITLES) : kind === "count" ? [String(between(random, 1, 20))] : [];
  const values = first.length > 0 ? first : [`Synthetic text ${between(random, 1000, 9999)}`, `Test ${between(random, 10, 99)}`, `T${between(random, 1, 9)}`];
  if (rules.length === 0 || request.type === "Client.CompanyName") return values;
  // The validators of the question show the form that it needs.
  const own = rules.flatMap((rule): string[] => {
    const test = rule.testValue ?? "";
    if (rule.testValueType === "Lookup") return shuffled(random, sendable(lookupOf(rule, context) ?? []));
    if (rule.testValueType === "Decimal") return numberCandidates(random, request, context, [test]);
    if (rule.testValueType === "Date") return dateCandidates(random, { ...request, type: "DatePicker" }, context, [test]);
    if (rule.testValueType !== "String") return ["true", "false"];
    if (rule.testType === "MULTI_CONTAINS") return shuffled(random, test.split("|"));
    if (rule.testType === "CONTAINS") return [`Synthetic ${test}`, test];
    if (rule.testType === "EMAIL") return [person().email];
    return rule.testType === "EQUAL" ? [test] : [];
  });
  // No number here starts with 0, so none reads as a phone number.
  const digits = ALL_DIGITS.map((length) => String(between(random, 10 ** (length - 1), 10 ** length - 1)));
  return [...values, ...own.filter((value) => value !== ""), ...digits, "Synthetic", "SYNTHETIC", "synthetic"];
}

// ---- Lookups and rules ----

// A quote refuses a lookup answer with "/" (docs/core-issues/r25-lookup-answer-with-slash.md) or "]"
// (SchemeServe.DataLookupsApi/BLL/DataLookupService.cs:174-177), also when the lookup holds it.
function sendable(options: readonly string[]): string[] {
  return options.filter((option) => option.trim() !== "" && !/[/\]]/.test(option));
}

// The options of the data lookup of a rule, or undefined when Assist did not load them. A loaded lookup holds its first
// column only.
function lookupOf(rule: Rule, context: ValueContext): readonly string[] | undefined {
  if (rule.testParameterColumnIndex > 1) return undefined;
  return readLookup(rule.testParameter ?? "", context);
}

function readLookup(raw: string, { lookups }: ValueContext): readonly string[] | undefined {
  const id = lookupIdOf(raw);
  return lookups.get(raw) ?? (id === null ? undefined : lookups.get(String(id)));
}

// The lookup check of a question type (VD:415-445, RES:256-300). An empty value fails, because Core finds no route for it
// (docs/core-issues/r24-empty-table-lookup-column-fails.md).
export function lookupMatch(raw: string, value: string, context: ValueContext): Match {
  if (value === "") return MATCH.no;
  const options = readLookup(raw, context);
  if (options === undefined) return { known: false, reason: UNFILLED_TEXT["lookup-not-read"] };
  if (sendable(options).some((option) => upper(option) === upper(value))) return MATCH.yes;
  return options.some((option) => upper(option).includes(upper(value))) ? { known: false, reason: "The value is only a part of an entry of the lookup." } : MATCH.no;
}

const isTrue = (match: Match) => match.known && match.value;
const isFalse = (match: Match) => match.known && !match.value;
const MATCH = { yes: { known: true, value: true }, no: { known: true, value: false } } as const;

// The match of one validator rule. It adds two cases to matchAnswer: a data lookup that Assist loaded (RES:253-308), and
// an email of the reserved domain.
export function holds(rule: Rule, value: string, context: ValueContext): Match {
  if (rule.testValueType === "Lookup") {
    const options = lookupOf(rule, context);
    if (options !== undefined) {
      const same = options.some((option) => upper(option) === upper(value));
      const inside = options.some((option) => upper(option).includes(upper(value)));
      switch (rule.testType) {
        case "IN_LOOKUP":
        case "LOOKUP_EQUAL":
          return value !== "" && same ? MATCH.yes : MATCH.no;
        case "NOT_IN_LOOKUP":
        case "LOOKUP_NOT_EQUAL":
          return value === "" || !inside ? MATCH.yes : MATCH.no;
        default:
      }
    }
  }
  if (rule.testType === "EMAIL" && isMadeUpEmail(value)) return MATCH.yes;
  return matchAnswer(rule, value, context.now);
}

// The rules of the page validators in the scope of the quote type, by the folded name that each rule tests. A rule that
// names only a column gets the name of its table, as Core does (VD:799-806).
export function validatorRules(scope: QuoteScope): Map<string, Rule[]> {
  const found = new Map<string, Rule[]>();
  for (const { name, rule } of pageRules(scope)) found.set(upper(name), [...(found.get(upper(name)) ?? []), rule]);
  return found;
}

// Each rule of the page validators, in set order, with the full name that it tests.
export function pageRules(scope: QuoteScope): { name: string; rule: Rule }[] {
  return scope.pages
    .flatMap((page) => page.validators.flatMap((validator) => validator.rules))
    .flatMap((rule) => {
      const name = rule.testQuestionName;
      if (name === null) return [];
      const column = scope.columnParents.has(name) ? name : [...scope.columnParents.keys()].find((key) => key.endsWith(`_${name}`));
      return [{ name: column ?? name, rule }];
    });
}

export function ruleText(rule: Rule): string {
  return [rule.testType, rule.testValue ?? ""].join(" ").trim();
}

// Why no candidate passed: the first rule that refused them all, or else all the rules together.
function refusalOf(candidates: readonly string[], rules: readonly Rule[], context: ValueContext): NoValue {
  for (const rule of rules) {
    const matches = candidates.map((candidate) => holds(rule, candidate, context));
    if (matches.some(isTrue)) continue;
    if (rule.testType === "REGEX" || rule.testType === "NOT_REGEX") return { reason: "pattern", detail: rule.testValue };
    if (rule.testValueType === "Lookup" && lookupOf(rule, context) === undefined) return { reason: "lookup-not-read", detail: lookupName(rule.testParameter ?? "") };
    const unread = matches.find((match) => !match.known);
    if (unread !== undefined && !unread.known) return { reason: "rule-not-read", detail: unread.reason };
    return { reason: "validator", detail: ruleText(rule) };
  }
  return { reason: "validator", detail: rules.map(ruleText).join(", ") };
}

function lookupName(raw: string): string {
  const id = lookupIdOf(raw);
  return id === null ? raw : String(id);
}

// ---- One value ----

type Candidates = { values: string[] } | NoValue;

function partCandidates(random: Random, part: string, request: ValueRequest, context: ValueContext): Candidates {
  const person = madeUpPerson(seededRandom(`${context.seed}|person|${request.personKey}`));
  const place = madeUpPlace(seededRandom(`${context.seed}|place|${request.personKey}`));
  switch (part) {
    case "Title":
      return { values: shuffled(random, request.options !== null && request.options.length > 0 ? request.options : TITLES) };
    case "Firstname":
      return { values: [person.firstName] };
    case "Surname":
      return { values: [person.surname] };
    case "Email":
      return { values: [person.email] };
    case "AddressLine1":
      return { values: [place.line1] };
    case "AddressLine2":
      return { values: [`Unit ${between(random, 1, 99)}`] };
    case "TownCity":
      return { values: [place.town] };
    case "County":
      return { values: [place.county] };
    case "Postcode":
      return { values: [place.postcode, place.postcode.replace(" ", "")] };
    // An employer reference has a three-digit office number. These values show that they are not real.
    case "taxOfficeNumber":
      return { values: ["000"] };
    case "employersReferenceNumber":
      return { values: [`TEST${between(random, 1000, 9999)}`] };
    default:
      return { values: [] };
  }
}

function candidatesOf(random: Random, request: ValueRequest, context: ValueContext, rules: readonly Rule[]): Candidates {
  const { type } = request;
  const tests = rules.map((rule) => rule.testValue ?? "");
  if (type === null) return { reason: "no-known-value", detail: null };
  const notFilled = NOT_FILLED[type];
  if (notFilled !== undefined) return { reason: notFilled, detail: type };
  if (type === "Hidden" || request.readOnly) return { reason: "set-by-scheme", detail: null };
  if (request.part !== null) return partCandidates(random, request.part, request, context);
  if (LOOKUP_TYPES.includes(type)) {
    const options = request.lookupId === null ? undefined : readLookup(request.lookupId, context);
    if (options === undefined) return { reason: "lookup-not-read", detail: request.lookupId === null ? null : lookupName(request.lookupId) };
    const values = shuffled(random, sendable(options));
    return values.length === 0 ? { reason: "no-option", detail: null } : { values };
  }
  if (type === "CheckBox") return { values: request.required || request.fallback === "checked" ? ["checked"] : shuffled(random, ["checked", ""]) };
  if (request.options !== null) {
    // Core joins the options with "|" for its check, so an option with that character never matches (VD:345-373).
    const values = request.options.filter((option) => option.trim() !== "" && !isPlaceholder(option) && !option.includes("|"));
    return values.length === 0 ? { reason: "no-option", detail: null } : { values: shuffled(random, values) };
  }
  if (DATE_TYPES.includes(type)) {
    const values = dateCandidates(random, request, context, tests);
    return values.length === 0 ? { reason: "date-range", detail: null } : { values };
  }
  if (isNumberControl(type) || MORE_NUMBER_TYPES.includes(type)) return { values: numberCandidates(random, request, context, tests) };
  return { values: textCandidates(random, request, context, rules) };
}

// A default can hold a real contact of the scheme, so the generator uses none for a person, a company, or a place.
function usesDefault(request: ValueRequest): boolean {
  if (request.fallback === null || request.fallback === "" || request.part !== null) return false;
  if (request.type === "Hidden" || request.readOnly) return true;
  if (request.type === null || request.options !== null || LOOKUP_TYPES.includes(request.type)) return true;
  const hasText = !DATE_TYPES.includes(request.type) && !isNumberControl(request.type) && !MORE_NUMBER_TYPES.includes(request.type) && request.type !== "CheckBox";
  return !hasText || ["other", "register"].includes(textKind(request));
}

// The default as an answer that the question takes, or null. Core refuses its own default when it is not an option
// (VD:345-373) or not an entry of the lookup (VD:415-445).
function validDefault(request: ValueRequest, context: ValueContext): string | null {
  const { type } = request;
  const value = request.fallback!;
  if (type === "CheckBox") return value === "checked" ? value : null;
  if (type !== null && DATE_TYPES.includes(type)) return isDate(value) ? value : null;
  if (type !== null && (isNumberControl(type) || MORE_NUMBER_TYPES.includes(type))) return /^-?\d+(?:\.\d+)?$/.test(value) ? value : null;
  const isLookup = type !== null && LOOKUP_TYPES.includes(type);
  if (!isLookup && request.options === null) return value;
  const read = isLookup ? (request.lookupId === null ? undefined : readLookup(request.lookupId, context)) : request.options!;
  // Assist cannot check a lookup that it did not read, so the default does not go out.
  const options = isLookup ? sendable(read ?? []) : (read ?? []).filter((option) => !isPlaceholder(option) && !option.includes("|"));
  return options.find((option) => foldOption(option) === foldOption(value)) ?? null;
}

// Why a value must not go out, or null. A register number can belong to a real company, so a question that asks for one
// takes a text only.
function blockedBy(request: ValueRequest, value: string): "register-number" | "real-contact" | null {
  if (hasRealContact(value)) return "real-contact";
  if (request.part !== null || request.options !== null) return null;
  const isText = request.type === "Text" || request.type === "TextArea" || request.type === "TextCapitalized";
  if ((!isText && request.type !== "Number") || textKind(request) !== "register") return null;
  return !isText || /^\d+$/.test(value) || value.replace(/\D/g, "").length > 4 ? "register-number" : null;
}

export type ValueResult = { ok: true; value: string } | ({ ok: false } & NoValue);

export function makeValue(request: ValueRequest, context: ValueContext, refused: ReadonlySet<string> = new Set()): ValueResult {
  const random = seededRandom(`${context.seed}|${upper(request.name)}`);
  const rules = context.rules.get(upper(request.baseName)) ?? [];
  const made = candidatesOf(random, request, context, rules);
  const values = "values" in made ? [...made.values] : [];
  // Half of the seeds keep the default of the question. When no other value passes, each seed keeps it.
  if (usesDefault(request)) {
    const isFirst = random() < 0.5;
    const value = validDefault(request, context);
    if (value === null && (request.type === "Hidden" || request.readOnly)) return { ok: false, reason: "bad-default", detail: null };
    if (value !== null && isFirst) values.unshift(value);
    else if (value !== null) values.push(value);
  }
  if (values.length === 0 && !("values" in made)) return { ok: false, ...made };
  const short = values.filter((value) => request.maxLength <= 0 || value.length <= request.maxLength);
  const limit = dateWindow(request.limits, context.today);
  const fitting = short.filter((value) => !isDate(value) || ((limit.first === null || value >= limit.first) && (limit.last === null || value <= limit.last)));
  const obeying = fitting.filter((value) => rules.every((rule) => isTrue(holds(rule, value, context))));
  const passing = obeying.filter((value) => blockedBy(request, value) === null);
  const value = passing.find((candidate) => !refused.has(candidate));
  if (value !== undefined) return { ok: true, value };
  if (passing.length > 0) return { ok: false, reason: "refused", detail: null };
  if (obeying.length > 0) return { ok: false, reason: blockedBy(request, obeying[0]!)!, detail: null };
  if (short.length === 0) return { ok: false, reason: "validator", detail: `maximum length ${request.maxLength}` };
  if (fitting.length === 0) return { ok: false, reason: "date-range", detail: null };
  return { ok: false, ...refusalOf(fitting, rules, context) };
}

// The check of an answer that the caller fixed. It gives the value to send, or the reason that the answer is not valid.
// A rule that code cannot evaluate does not refuse the answer. The number, date, and postcode forms come later, from
// checkMapping (answers.ts).
export function checkFixed(request: ValueRequest, value: string, context: ValueContext): ValueResult {
  const { type } = request;
  const rules = context.rules.get(upper(request.baseName)) ?? [];
  const broken = rules.find((rule) => isFalse(holds(rule, value, context)));
  if (value === "") {
    // Core reads the limits of the first entry only: the question, or the table of a column.
    const isEarly = request.limits[0] !== undefined && isFalse(dateLimit(value, request.limits[0], context.today));
    if (request.required || isEarly || (type !== null && LOOKUP_TYPES.includes(type))) return { ok: false, reason: "fixed-answer", detail: "The question needs an answer." };
    return broken === undefined ? { ok: true, value } : { ok: false, reason: "fixed-answer", detail: ruleText(broken) };
  }
  const isChoice = request.options !== null && (request.part === null || request.part === "Title");
  let options = isChoice ? request.options! : null;
  if (type !== null && LOOKUP_TYPES.includes(type)) {
    const read = request.lookupId === null ? undefined : readLookup(request.lookupId, context);
    if (read === undefined) return { ok: false, reason: "lookup-not-read", detail: request.lookupId === null ? null : lookupName(request.lookupId) };
    options = sendable(read);
  }
  let sent = value;
  if (options !== null) {
    const option = options.find((item) => foldOption(item) === foldOption(value));
    if (option === undefined || isPlaceholder(option) || option.includes("|")) return { ok: false, reason: "fixed-answer", detail: "The answer is not an option that a quote accepts." };
    sent = option;
  }
  if (type === "CheckBox" && value !== "checked") return { ok: false, reason: "fixed-answer", detail: 'A tick box takes "checked" or an empty answer.' };
  // An email can reach a real person, so only the reserved domain passes.
  if (hasRealEmail(sent)) return { ok: false, reason: "fixed-answer", detail: "A synthetic email must use example.com." };
  const isEmail = request.part === "Email" || (request.part === null && request.options === null && textKind(request) === "email");
  if (isEmail && !isMadeUpEmail(value)) return { ok: false, reason: "fixed-answer", detail: "A synthetic email must use example.com." };
  if (request.maxLength > 0 && sent.length > request.maxLength) return { ok: false, reason: "fixed-answer", detail: `maximum length ${request.maxLength}` };
  if (type !== null && DATE_TYPES.includes(type)) {
    const limit = dateWindow(request.limits, context.today);
    if (!isDate(value) || (limit.first !== null && value < limit.first) || (limit.last !== null && value > limit.last)) return { ok: false, reason: "fixed-answer", detail: "The date is outside the limits of the question, or it is not a yyyy-MM-dd date." };
  }
  if (type !== null && MORE_NUMBER_TYPES.includes(type) && !/^-?\d+(?:\.\d+)?$/.test(value)) return { ok: false, reason: "fixed-answer", detail: "The question needs a plain number." };
  if (broken !== undefined) return { ok: false, reason: "fixed-answer", detail: ruleText(broken) };
  return { ok: true, value: sent };
}
