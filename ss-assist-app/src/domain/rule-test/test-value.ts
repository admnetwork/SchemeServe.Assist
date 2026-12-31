// How the rule engine reads the two texts of a condition, beside dates (dates.ts): docs/rule-engine.md, "Values and comparisons".
// Source: the package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, AdmScript, RuleCondition.Evaluate, and RuleCondition.EvaluateRawValue.
// Readings CONDITION_TEST_VALUE and CONDITION_NUMBERS.
import type { RuleCondition, RuleOperator } from "../rules/types";

// The six operators that compare. The engine prepares the test value for these only.
export const COMPARE_OPERATORS: ReadonlySet<string> = new Set<RuleOperator>(["Equal_To", "Not_Equal_To", "Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"]);

// The engine compares two texts with each long dash as a hyphen.
export const withHyphens = (value: string): string => value.replaceAll("–", "-");

// The engine changes these texts of a test value, in this order. So a single quote becomes a double quote, and only \' gives a single quote.
const CHANGES: readonly (readonly [from: string, to: string])[] = [
  ["<b>", ""],
  ["</b>", ""],
  ["&gt;", ">"],
  ["&lt;", "<"],
  ["&apos;", "'"],
  ["&quot;", '"'],
  ["&nbsp;", " "],
  ["–", "-"],
  ["\\'", "^^"],
  ["'", '"'],
  ["^^", "'"],
];

export const preparedTestValue = (stored: string): string => CHANGES.reduce((value, [from, to]) => value.replaceAll(from, to), stored);

// The spaces that .NET permits around a number. A space inside a number, a currency sign, and a percent sign give no number.
const NUMBER = /^[\t-\r ]*(?:([-+]?)(\d[\d,]*(?:\.\d*)?|\.\d+)(e[-+]?\d+)?[\t-\r ]*([-+]?)|(\()(\d[\d,]*(?:\.\d*)?|\.\d+)(e[-+]?\d+)?[\t-\r ]*\))[\t-\r ]*$/i;
// The engine reads a test value as a double first, which can round a number with more digits.
const EXACT_DIGITS = 15;
// Near the largest decimal of .NET, 7.9e28.
const LARGEST = 7e28;

// The number that the engine reads, undefined for a text that is no number, and "too long" for a number that the engine can round or refuse.
export function engineNumber(value: string): number | "too long" | undefined {
  const match = NUMBER.exec(value);
  if (match === null) return undefined;
  const [, before = "", plain, exponent, after = "", open, inside, insideExponent] = match;
  if (before !== "" && after !== "") return undefined;
  const digits = (plain ?? inside).replaceAll(",", "");
  const size = Number(`${digits}${exponent ?? insideExponent ?? ""}`);
  if (digits.replace(".", "").replace(/^0+/, "").length > EXACT_DIGITS || size > LARGEST) return "too long";
  return open !== undefined || before === "-" || after === "-" ? 0 - size : size;
}

// The text of a number with two decimals, as the engine makes it for the contents and the pattern of two numbers (EvaluateDecimal). A half
// rounds away from 0. Undefined for a number that engineNumber does not know, and for one below 0 that becomes 0.00: versions of .NET
// write it as 0.00 or as -0.00.
export function twoDecimals(value: string): string | undefined {
  const number = engineNumber(value);
  if (typeof number !== "number") return undefined;
  const size = Math.abs(number);
  if (size >= 1e21) return undefined;
  const [whole, part = ""] = (size < 1e-6 ? "0" : String(size)).split(".");
  const cents = String(BigInt(whole + part.slice(0, 2).padEnd(2, "0")) + (part.charAt(2) >= "5" ? 1n : 0n)).padStart(3, "0");
  const text = `${cents.slice(0, -2)}.${cents.slice(-2)}`;
  if (text === "0.00" && /[-(]/.test(value.replace(/e-/i, ""))) return undefined;
  return number < 0 ? `-${text}` : text;
}

const PLAIN = /[a-z0-9 ]/;

// True when Assist knows the order of two different texts in .NET: the first characters that differ are a letter of the alphabet with no
// accent, a digit, or a space. Another character can come at another place there, or have no effect.
export function hasKnownOrder(left: string, right: string): boolean {
  const [a, b] = [left.toLowerCase(), right.toLowerCase()];
  if (a === b) return true;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return [a, b].every((item) => at === item.length || PLAIN.test(item.charAt(at)));
}

// True when an answer is the same as the stored test value, and the engine finds no match because it changed a single quote.
export function quoteStopsMatch({ operator, testValue }: Pick<RuleCondition, "operator" | "testValue">, answer: string): boolean {
  if (!operator.known || !COMPARE_OPERATORS.has(operator.name) || testValue === null) return false;
  const same = (value: string) => withHyphens(value).toLowerCase() === withHyphens(answer).toLowerCase();
  return testValue.includes("'") && same(testValue) && !same(preparedTestValue(testValue));
}
