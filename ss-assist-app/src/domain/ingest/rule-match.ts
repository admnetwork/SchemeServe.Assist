import type { ComparisonType, Rule } from "../question-set/types";

// Core's match of one rule against one answer. Source: ../SchemeServe.Core.
// RES is SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs, which
// converts each rule of the set before RES reads it (VD:787-865).
// This file covers RES:129-187 and the helpers that it calls. The visibility checks of RES:111-127 need the state of
// the other questions, so in-play.ts does them.
// Core gives a boolean. Here a rule that code cannot evaluate gives a reason in place of a guess.

export type Match = { known: true; value: boolean } | { known: false; reason: string };

const TRUE: Match = { known: true, value: true };
const FALSE: Match = { known: true, value: false };

function known(value: boolean): Match {
  return value ? TRUE : FALSE;
}

function unknown(reason: string): Match {
  return { known: false, reason };
}

// The comparison that Core uses. VD:855-865 maps the lookup comparisons of the set. The other names match the members
// of Rule.ComparisonTypes in SchemeServe.QuoteApi/Models/Validation/Rule.cs:11-25.
type CoreComparison = Exclude<ComparisonType, "IN_LOOKUP" | "NOT_IN_LOOKUP" | "LOOKUP_EQUAL" | "LOOKUP_NOT_EQUAL">;

function coreComparison(type: ComparisonType): CoreComparison {
  switch (type) {
    case "IN_LOOKUP":
      return "CONTAINS";
    case "NOT_IN_LOOKUP":
      return "NOT_CONTAINS";
    case "LOOKUP_EQUAL":
      return "EQUAL";
    case "LOOKUP_NOT_EQUAL":
      return "NOT_EQUAL";
    default:
      return type;
  }
}

// StringComparison.OrdinalIgnoreCase compares the upper case form of each UTF-16 unit. A unit whose upper case form
// is longer than one unit, such as "ß", stays as it is, as the simple case map of .NET keeps it.
export function upper(value: string): string {
  let result = "";
  for (const unit of value) {
    const upperUnit = unit.toUpperCase();
    result += upperUnit.length === unit.length ? upperUnit : unit;
  }
  return result;
}

function equalsIgnoreCase(a: string, b: string): boolean {
  return upper(a) === upper(b);
}

// string.Compare(a, b, OrdinalIgnoreCase): the sign of the ordinal compare of the upper case forms.
function compareIgnoreCase(a: string, b: string | null): number {
  if (b === null) return 1;
  const left = upper(a);
  const right = upper(b);
  return left === right ? 0 : left < right ? -1 : 1;
}

// DateTime.MinValue, the value of a DateTime that TryParse did not set (RES:333-337, VD:842-845).
const MIN_DATE = Number.NEGATIVE_INFINITY;

// The tokens of RES:20. Array.Contains compares with case, so "Today" is not a token.
const DATE_TOKENS: readonly string[] = ["[Now]", "today"];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,7}))?)?)?$/;

const MONTH_NAMES = /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/i;

type ParsedDate = { ok: true; value: number } | { ok: false; reason: string };

// DateTime.TryParse for the forms that give one sure result in every culture: yyyy-MM-dd, with an optional time.
// An empty text, or a text with no digit and no month name, cannot give a date, so it is DateTime.MinValue.
// Core reads an answer with the invariant culture (RES:333-337) and a test date with the server culture (VD:842-845).
// Code here reads only yyyy-MM-dd, so any other text with a digit or a month name is reported.

// The reason for a date that code here does not read, by the source of the text.
const DATE_REASONS = {
  answer: (text: string) => `Core reads the answer "${text}" with the invariant culture (RES:333-337). Code here reads only yyyy-MM-dd.`,
  test: (text: string) => `Core reads the test date "${text}" with the server culture (VD:842-845), so its meaning can change with the culture.`,
};

function parseDate(text: string | null, source: keyof typeof DATE_REASONS): ParsedDate {
  if (text === null || text === "") return { ok: true, value: MIN_DATE };
  const match = ISO_DATE.exec(text);
  if (match === null) {
    if (!/\d/.test(text) && !MONTH_NAMES.test(text)) return { ok: true, value: MIN_DATE };
    return { ok: false, reason: DATE_REASONS[source](text) };
  }
  const parts: (string | undefined)[] = match.slice(1, 8);
  const [year, month, day, hour, minute, second] = parts.slice(0, 6).map((part) => Number(part ?? "0"));
  const fraction = parts[6] === undefined ? 0 : Number(`0.${parts[6]}`) * 1000;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  const valid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60 && second < 60;
  if (!valid || year === 0) return { ok: false, reason: `The date "${text}" is not a valid date.` };
  return { ok: true, value: date.getTime() + fraction };
}

type ParsedNumber = { ok: true; value: number; valid: boolean } | { ok: false; reason: string };

// The plain form of a number: a sign, digits with optional thousands commas, and a decimal point.
export const PLAIN_NUMBER = /^[+-]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)$/;

// decimal.TryParse. When it fails, the answer is 0 (RES:380-384), and the test value keeps its default 0
// (VD:832-835, SchemeServe.QuoteApi/Models/Validation/Rule.cs:74).
// Core reads the answer with NumberStyles.Any and the invariant culture (RES:380-384), and the test value with the
// server culture (VD:832). Some texts fail in every culture:
// - A text with no digit.
// - A text with "-" between two digits, such as a date. A sign may only lead or trail the number, and no .NET
//   culture uses "-" as a decimal or group separator.
// A plain number has the same value in every culture that uses "." for the decimal point. Any other text with a
// digit is reported, because a style or a culture can read it, for example "(1)" and "1e3". A number with more than
// 15 digits is reported, because a JavaScript number cannot hold it.
function parseDecimal(text: string | null): ParsedNumber {
  const trimmed = (text ?? "").trim();
  if (!/\d/.test(trimmed) || /\d-\d/.test(trimmed)) return { ok: true, value: 0, valid: false };
  if (!PLAIN_NUMBER.test(trimmed)) return { ok: false, reason: `The number "${trimmed}" is not in a plain form, so a number style or a culture can change its value.` };
  if (trimmed.replace(/\D/g, "").length > 15) return { ok: false, reason: `The number "${trimmed}" has too many digits.` };
  return { ok: true, value: Number(trimmed.replace(/,/g, "")), valid: true };
}

// bool.TryParse: "true" or "false" in any case, with white space around it. Any other text is false.
function parseBool(text: string | null): boolean {
  return (text ?? "").trim().toLowerCase() === "true";
}

// The .NET forms that JavaScript reads in another way or refuses: inline options, named groups, atomic groups,
// conditionals, \A, \Z, \z, \G, Unicode classes, and class subtraction.
const DOTNET_ONLY = /\(\?(?![:=!]|<[=!])|\\[AZzGpPk]|-\[/;
const UNICODE_SENSITIVE = /\\[dDwWsSbB]/;

// new Regex(TestValue) at VD:825, then IsMatch at RES:454. Core throws at load for a null or bad pattern.
function dotNetRegex(pattern: string | null, answer: string): { ok: true; regex: RegExp } | { ok: false; reason: string } {
  if (pattern === null) return { ok: false, reason: "The regex has no pattern, so Core refuses the set when it loads the triggers." };
  if (DOTNET_ONLY.test(pattern)) return { ok: false, reason: `The regex "${pattern}" uses a .NET form that JavaScript reads in another way.` };
  // .NET reads \d, \w, \s, and \b with Unicode classes, and "$" also matches before a final line feed.
  // "." also matches a carriage return and the Unicode line separators in .NET.
  if (/[^\x00-\x7f]/.test(answer) && UNICODE_SENSITIVE.test(pattern)) {
    return { ok: false, reason: `The regex "${pattern}" reads a class that .NET extends past ASCII.` };
  }
  if (answer.endsWith("\n") && pattern.includes("$")) return { ok: false, reason: `The regex "${pattern}" reads "$" before a final line feed.` };
  if (/[\r\u2028\u2029]/.test(answer) && pattern.includes(".")) return { ok: false, reason: `The regex "${pattern}" reads "." across a line break.` };
  try {
    return { ok: true, regex: new RegExp(pattern) };
  } catch {
    return { ok: false, reason: `The regex "${pattern}" does not compile in JavaScript.` };
  }
}

// RES:418-482.
function stringMatch(comparison: CoreComparison, initial: boolean, answer: string, testValue: string | null): Match {
  switch (comparison) {
    case "EQUAL":
      return known(testValue !== null && equalsIgnoreCase(answer, testValue));
    case "NOT_EQUAL":
      return known(testValue === null || !equalsIgnoreCase(answer, testValue));
    case "GREATER_THAN":
      return known(compareIgnoreCase(answer, testValue) > 0);
    case "LESS_THAN":
      return known(compareIgnoreCase(answer, testValue) < 0);
    case "CONTAINS":
    case "NOT_CONTAINS": {
      // IndexOf(null) throws ArgumentNullException.
      if (testValue === null) return unknown("The rule has no test value, so Core throws.");
      const found = upper(answer).includes(upper(testValue));
      return known(comparison === "CONTAINS" ? found : !found);
    }
    case "REGEX":
    case "NOT_REGEX": {
      const compiled = dotNetRegex(testValue, answer);
      if (!compiled.ok) return unknown(compiled.reason);
      const found = compiled.regex.test(answer);
      return known(comparison === "REGEX" ? found : !found);
    }
    case "EMAIL":
      // EmailAddressValidator is not copied here, so only an empty answer has a sure result.
      return answer === "" ? TRUE : unknown("Core checks the email form with its own validator.");
    case "MULTI_CONTAINS":
      // TestString.Split throws NullReferenceException for a null test value.
      if (testValue === null) return unknown("The rule has no test value, so Core throws.");
      return known(answer === "" || testValue.split("|").some((option) => equalsIgnoreCase(option, answer)));
    default:
      return known(initial);
  }
}

// RES:331-376. The answer is read at RES:333-343, the test date at VD:842-845.
function dateMatch(comparison: CoreComparison, initial: boolean, answer: string, testValue: string | null, now: Date): Match {
  if (!["EQUAL", "NOT_EQUAL", "GREATER_THAN", "LESS_THAN", "DATATYPE"].includes(comparison)) return known(initial);
  let answerDate: number;
  let answerValid: boolean;
  if (DATE_TOKENS.includes(answer)) {
    answerDate = now.getTime();
    answerValid = true;
  } else {
    const parsed = parseDate(answer, "answer");
    if (!parsed.ok) return unknown(parsed.reason);
    answerDate = parsed.value;
    answerValid = parsed.value !== MIN_DATE;
  }
  if (comparison === "DATATYPE") return known(answer === "" || answerValid);
  const test = parseDate(testValue, "test");
  if (!test.ok) return unknown(test.reason);
  switch (comparison) {
    case "EQUAL":
      return known(answerDate === test.value);
    case "NOT_EQUAL":
      return known(answerDate !== test.value);
    case "GREATER_THAN":
      return known(answerDate > test.value);
    default:
      return known(answerDate < test.value);
  }
}

// RES:378-416.
function decimalMatch(comparison: CoreComparison, initial: boolean, answer: string, testValue: string | null): Match {
  if (!["EQUAL", "NOT_EQUAL", "GREATER_THAN", "LESS_THAN", "DATATYPE"].includes(comparison)) return known(initial);
  const parsed = parseDecimal(answer);
  if (!parsed.ok) return unknown(parsed.reason);
  if (comparison === "DATATYPE") return known(answer === "" || parsed.valid);
  const test = parseDecimal(testValue);
  if (!test.ok) return unknown(test.reason);
  switch (comparison) {
    case "EQUAL":
      return known(parsed.value === test.value);
    case "NOT_EQUAL":
      return known(parsed.value !== test.value);
    case "GREATER_THAN":
      return known(parsed.value > test.value);
    default:
      return known(parsed.value < test.value);
  }
}

// RES:310-329. The test value is read at VD:837-840.
function boolMatch(comparison: CoreComparison, initial: boolean, answer: string, testValue: string | null): Match {
  if (comparison === "EQUAL") return known(parseBool(answer) === parseBool(testValue));
  if (comparison === "NOT_EQUAL") return known(parseBool(answer) !== parseBool(testValue));
  return known(initial);
}

// The match of one rule against the answer of its test question. answer is "" when the request has no answer
// (RES:141-143). now is the time that the tokens of RES:20 stand for.
export function matchAnswer(rule: Rule, answer: string, now: Date): Match {
  const comparison = coreComparison(rule.testType);
  // VD:823-826 compiles the regex of every REGEX rule at load, whatever its data type.
  if ((comparison === "REGEX" || comparison === "NOT_REGEX") && rule.testValueType !== "String") {
    const compiled = dotNetRegex(rule.testValue, answer);
    if (!compiled.ok) return unknown(compiled.reason);
  }
  // RES:136-139. The validation mode of RES:130-134 does not apply: :validate-all uses ReturnAll
  // (SchemeServe.QuoteApi/Controllers/ValidationController.cs:125).
  const initial = comparison === "DATATYPE" || comparison === "EMAIL";
  switch (rule.testValueType) {
    case "String":
      return stringMatch(comparison, initial, answer, rule.testValue);
    case "Date":
      return dateMatch(comparison, initial, answer, rule.testValue, now);
    case "Decimal":
      return decimalMatch(comparison, initial, answer, rule.testValue);
    case "Boolean":
      return boolMatch(comparison, initial, answer, rule.testValue);
    case "Lookup":
      return unknown(`The rule reads data lookup "${rule.testParameter ?? ""}" on the server (RES:253-308).`);
    case "Field":
      // VD:847-850 sets TestQuestionField, but nothing sets TestField, so RES:174 reads the answer of a null name.
      return unknown("A Field rule compares with a field that Core does not set (RES:172-179).");
  }
}
