// compare(operator, left, right): the result of one rule operator, or "not evaluated" with the reason.
// left is the value of the condition. right is the test value. See "Assist's reading of the rules" in
// docs/specs/done/slice-3-rules-view.md. Each assumption is a reading in src/domain/rules/readings.ts.
// The function never throws. A reason never holds a case value.
import { asText, compareValues, type EmptySide, type FormulaValue } from "../formula/evaluate";
import type { CompareOperator } from "../formula/parse";
import { readDateLimit } from "../rules/date-limit";
import type { ConditionOperator, RuleOperator } from "../rules/types";
import { dateOrder } from "./dates";
import { engineNumber, hasKnownOrder, preparedTestValue, twoDecimals, withHyphens } from "./test-value";

export type Comparison = { kind: "true" } | { kind: "false" } | { kind: "not evaluated"; reason: string };

type NotEvaluated = Extract<Comparison, { kind: "not evaluated" }>;

const notEvaluated = (reason: string): NotEvaluated => ({ kind: "not evaluated", reason });
const result = (value: boolean): Comparison => ({ kind: value ? "true" : "false" });

const CASE_REASON = "The case of a comparison is open question 23, so Assist does not choose one.";

function caseDiffers(exact: boolean, ignored: boolean): NotEvaluated {
  return notEvaluated(
    `The case of the text changes the result: with exact case it is ${exact}, and with case ignored it is ${ignored}. ${CASE_REASON}`,
  );
}

// Reading CONDITION_OPERATORS: the six operators that compareValues gives, with the rule of FORMULA_TWO_READINGS.
const ORDERED: Partial<Record<RuleOperator, CompareOperator>> = {
  Equal_To: "=",
  Not_Equal_To: "<>",
  Greater_Than: ">",
  Greater_Than_Or_EqualTo: ">=",
  Less_Than: "<",
  Less_Than_Or_Equal_To: "<=",
};

// The reason that an operator is never evaluated, or null. Reading FILE_AND_LIST_OPERATORS.
export function operatorReason(operator: ConditionOperator): string | null {
  if (!operator.known) return `Assist does not know the operator ${operator.text}. It is not one of the 13 operators of Core.`;
  switch (operator.name) {
    case "In_File":
    case "Not_In_File":
      return `The operator ${operator.name} reads a file that Assist cannot read.`;
    case "In_Sanctions_Data":
      return "The operator In_Sanctions_Data reads sanctions data that Assist cannot read.";
    case "Contained_In_List":
      return "No source gives the form of the list for the operator Contained_In_List.";
    default:
      return null;
  }
}

// A text for Contains and Regular_Expression. A number reads as its decimal text. Reading CONDITION_OPERATORS.
function textOf(value: FormulaValue, user: string): string | NotEvaluated {
  if (value.kind === "text" || value.kind === "number") return asText(value);
  return notEvaluated(`The operator ${user} needs a text. It cannot use ${value.kind === "date" ? "a date" : "true or false"}.`);
}

const isNotEvaluated = (value: unknown): value is NotEvaluated =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "not evaluated";

const TOO_LONG_REASON = "One of the two numbers has more than 15 digits or is very large. The rule engine can round it, and Assist does not know the result.";

// The engine compares the contents and the pattern of two numbers as texts with two decimals. Reading CONDITION_NUMBERS.
// Null when one of the two is no number.
function numberTexts(value: string, test: string): [string, string] | NotEvaluated | null {
  const numbers = [engineNumber(value), engineNumber(test)];
  if (numbers.includes(undefined)) return null;
  if (numbers.includes("too long")) return notEvaluated(TOO_LONG_REASON);
  const [a, b] = [twoDecimals(value), twoDecimals(test)];
  return a === undefined || b === undefined ? notEvaluated("Assist does not know how the rule engine writes one of the two numbers with two decimals.") : [a, b];
}

function contains(name: "Contains" | "Not_Contains", left: FormulaValue, right: FormulaValue): Comparison {
  const value = textOf(left, name);
  if (isNotEvaluated(value)) return value;
  const test = textOf(right, name);
  if (isNotEvaluated(test)) return test;
  const numbers = numberTexts(value, test);
  if (isNotEvaluated(numbers)) return numbers;
  const [whole, part] = numbers ?? [withHyphens(value), withHyphens(test)];
  const exact = whole.includes(part);
  const ignored = whole.toLowerCase().includes(part.toLowerCase());
  if (exact !== ignored) return caseDiffers(exact, ignored);
  return result(name === "Contains" ? exact : !exact);
}

// A bounded quantifier, such as {2} or {2,5}.
const BOUND = /^\{\d+(,\d*)?\}/;
const NESTED_QUANTIFIER = "a nested quantifier, such as (a+)+, or a repeated group with an alternation, such as (a|b)*";

// The constructs of a .NET pattern that Assist refuses, because .NET and JavaScript read them differently.
// Reading REGULAR_EXPRESSION_ENGINE.
export const NET_ONLY_CONSTRUCTS: readonly string[] = [
  "an inline option, such as (?i) or (?i:x)",
  "an atomic group (?>x)",
  "a named group in quotes (?'name'x)",
  "a balancing group (?<a-b>x)",
  "a conditional (?(x)yes|no)",
  "a comment (?#x)",
  "a class subtraction [a-z-[aeiou]]",
  "a Unicode category \\p{x} or \\P{x}",
  "an anchor \\A, \\Z, \\z, or \\G",
  "a lookbehind (?<=x) or (?<!x)",
  "the escape \\a or \\e",
  "an escape of a letter that .NET does not know",
  "a quantifier after a quantifier, such as a possessive quantifier a++",
  "a ] at the start of a class",
  "a group number, such as \\1, in a pattern with named groups",
  // A slow pattern. The match can take exponential time, and JavaScript cannot stop a match, so the browser stops.
  NESTED_QUANTIFIER,
];

// Escapes of a letter that both engines read the same way. Each other letter escape is refused.
const SHARED_ESCAPES = new Set(["d", "D", "w", "W", "s", "S", "b", "B", "t", "n", "r", "f", "v", "x", "u", "c", "k"]);
const SHARED_CLASS_ESCAPES = new Set(["d", "D", "w", "W", "s", "S", "b", "t", "n", "r", "f", "v", "x", "u", "c"]);
// Shorthands that .NET reads with Unicode and JavaScript reads with ASCII only.
const SHORTHANDS = new Set(["d", "D", "w", "W", "s", "S", "b", "B"]);

type Scan = { refusal: string | null; shorthand: boolean; dollar: boolean; dot: boolean };

const DIFFERENT = ".NET and JavaScript read it differently, so Assist does not evaluate it.";
const SLOW = "Such a pattern can take a very long time to match, and JavaScript cannot stop a match, so Assist does not evaluate it.";

function refuse(construct: string, why = DIFFERENT): Scan {
  return { refusal: `The pattern has ${construct}. ${why}`, shorthand: false, dollar: false, dot: false };
}

function letterEscape(letter: string, inClass: boolean): Scan | null {
  if (letter === "p" || letter === "P") return refuse("a Unicode category \\p{x} or \\P{x}");
  if (letter === "a" || letter === "e") return refuse("the escape \\a or \\e");
  if (!inClass && "AZzG".includes(letter)) return refuse("an anchor \\A, \\Z, \\z, or \\G");
  const shared = inClass ? SHARED_CLASS_ESCAPES : SHARED_ESCAPES;
  if (!shared.has(letter)) return refuse(`the escape \\${letter}, which .NET does not know`);
  return null;
}

function groupStart(pattern: string, i: number): Scan | null {
  const rest = pattern.slice(i + 2);
  if (/^[imnsx-]/.test(rest)) return refuse("an inline option, such as (?i) or (?i:x)");
  if (rest.startsWith(">")) return refuse("an atomic group (?>x)");
  if (rest.startsWith("'")) return refuse(/^'[^']*-/.test(rest) ? "a balancing group (?<a-b>x)" : "a named group in quotes (?'name'x)");
  if (rest.startsWith("(")) return refuse("a conditional (?(x)yes|no)");
  if (rest.startsWith("#")) return refuse("a comment (?#x)");
  if (rest.startsWith("<=") || rest.startsWith("<!")) return refuse("a lookbehind (?<=x) or (?<!x)");
  if (/^<[^>]*-/.test(rest)) return refuse("a balancing group (?<a-b>x)");
  return null;
}

// Read the pattern once. Return the first refused construct, and the constructs that depend on the value.
function scanPattern(pattern: string): Scan & { named: boolean; numbered: boolean } {
  let inClass = false;
  let classStart = -1;
  let quantified = false;
  let named = false;
  let numbered = false;
  // One entry for each open group: true when the group holds a quantifier or an alternation.
  const groups: boolean[] = [];
  const markGroup = () => {
    if (groups.length > 0) groups[groups.length - 1] = true;
  };
  const found = { shorthand: false, dollar: false, dot: false };
  const stop = (scan: Scan) => ({ ...scan, named, numbered });
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\") {
      const next = pattern[i + 1] ?? "";
      if (/[A-Za-z]/.test(next)) {
        const refused = letterEscape(next, inClass);
        if (refused) return stop(refused);
        if (SHORTHANDS.has(next)) found.shorthand = true;
        if (!inClass && next === "k" && pattern[i + 2] === "'") return stop(refuse("a named group in quotes (?'name'x)"));
      } else if (!inClass && /[1-9]/.test(next)) {
        numbered = true;
      }
      i += 1;
      quantified = false;
      continue;
    }
    if (inClass) {
      const atStart = i === classStart + 1 || (i === classStart + 2 && pattern[classStart + 1] === "^");
      if (char === "]" && atStart) return stop(refuse("a ] at the start of a class"));
      if (char === "]") inClass = false;
      else if (char === "-" && pattern[i + 1] === "[") return stop(refuse("a class subtraction [a-z-[aeiou]]"));
      continue;
    }
    if (char === "[") {
      inClass = true;
      classStart = i;
      quantified = false;
      continue;
    }
    if (char === "(" && pattern[i + 1] === "?") {
      const refused = groupStart(pattern, i);
      if (refused) return stop(refused);
      if (pattern[i + 2] === "<") named = true;
      groups.push(false);
      i += 1;
      quantified = false;
      continue;
    }
    if (char === "(") {
      groups.push(false);
      quantified = false;
      continue;
    }
    if (char === ")") {
      const risky = groups.pop() ?? false;
      // The inner quantifier or alternation stays inside each outer group.
      if (risky) markGroup();
      const next = pattern[i + 1];
      const repeated = next === "*" || next === "+" || (next === "{" && BOUND.test(pattern.slice(i + 1)));
      if (risky && repeated) return stop(refuse(NESTED_QUANTIFIER, SLOW));
      quantified = false;
      continue;
    }
    if (char === "|") {
      markGroup();
      quantified = false;
      continue;
    }
    if (char === "{") {
      const bound = BOUND.exec(pattern.slice(i));
      if (bound) {
        i += bound[0].length - 1;
        quantified = true;
        markGroup();
        continue;
      }
    }
    if (char === "*" || char === "+" || char === "?") {
      markGroup();
      // A ? after a quantifier makes it lazy. Both engines read it the same way.
      if (quantified && char !== "?") return stop(refuse("a quantifier after a quantifier, such as a possessive quantifier a++"));
      quantified = char !== "?" || !quantified;
      continue;
    }
    if (char === "$") found.dollar = true;
    if (char === ".") found.dot = true;
    quantified = false;
  }
  if (named && numbered) return stop(refuse("a group number, such as \\1, in a pattern with named groups"));
  return { refusal: null, ...found, named, numbered };
}

// Reading REGULAR_EXPRESSION_ENGINE. A refusal names the construct, never the value.
function regularExpression(left: FormulaValue, right: FormulaValue): Comparison {
  const value = textOf(left, "Regular_Expression");
  if (isNotEvaluated(value)) return value;
  const pattern = textOf(right, "Regular_Expression");
  if (isNotEvaluated(pattern)) return pattern;
  const numbers = numberTexts(value, pattern);
  if (isNotEvaluated(numbers)) return numbers;
  if (numbers !== null) {
    // The settings of the server decide the decimal sign. A dot in the pattern matches each character, and a comma does not.
    const [whole, part] = numbers;
    const [withDot, withComma] = [new RegExp(part).test(whole), whole.includes(part)];
    return withDot === withComma ? result(withDot) : notEvaluated("The settings of the server decide the decimal sign of the two numbers, and the sign changes the result. Assist does not know them.");
  }
  const scan = scanPattern(pattern);
  if (scan.refusal) return notEvaluated(scan.refusal);
  if (scan.shorthand && /[^\x00-\x7f]/.test(value)) {
    return notEvaluated("The pattern has a shorthand such as \\d or \\w, and the value has a character outside ASCII. .NET reads the shorthand with Unicode, and JavaScript with ASCII only.");
  }
  if (scan.dollar && value.endsWith("\n")) {
    return notEvaluated("The pattern has $, and the value ends with a line end. .NET and JavaScript read $ differently before a line end.");
  }
  if (scan.dot && /[\r\u2028\u2029]/.test(value)) {
    return notEvaluated("The pattern has ., and the value has a carriage return or a line separator. .NET and JavaScript read . differently on a line end.");
  }
  let exact: boolean;
  let ignored: boolean;
  try {
    exact = new RegExp(pattern).test(value);
    ignored = new RegExp(pattern, "i").test(value);
  } catch {
    return notEvaluated("The pattern of the test value does not compile.");
  }
  if (exact !== ignored) return caseDiffers(exact, ignored);
  return result(exact);
}

function fromEvaluation(evaluation: ReturnType<typeof compareValues>): Comparison {
  if (evaluation.kind === "boolean") return result(evaluation.value);
  if (evaluation.kind === "not evaluated") return evaluation;
  return notEvaluated("Assist could not compare the values.");
}

// Reading CONDITION_TEST_VALUE: the engine works out a test value that has a reference in [ ] of two or more characters. A text
// with no such reference stays as it is, also 50*2.
const REFERENCE = /\[[^\n][^\][]+\]/;
export const isFormulaText = (testValue: string): boolean => REFERENCE.test(testValue);

const FORMULA_REASON = "The test value is a formula. The rule engine works it out before it compares, and Assist does not work it out here.";

const isSpaces = (value: string) => value !== "" && value.trim() === "";

// A text that the engine reads as a number, as a number. Another text compares with each long dash as a hyphen. An empty text stays.
function engineValue(value: FormulaValue): FormulaValue | "too long" {
  if (value.kind !== "text") return value;
  const number = engineNumber(value.value);
  if (number === undefined) return { kind: "text", value: withHyphens(value.value) };
  return number === "too long" ? number : { kind: "number", value: number };
}

// The six operators, with the test value as the engine prepares it: numbers first, then dates, then text.
function compareInOrder(op: CompareOperator, left: FormulaValue, right: FormulaValue, emptySide: EmptySide): Comparison {
  const [a, b] = [engineValue(left), engineValue(right)];
  const isNumber = (value: typeof a) => value === "too long" || value.kind === "number";
  if (isNumber(a) && isNumber(b)) return a === "too long" || b === "too long" ? notEvaluated(TOO_LONG_REASON) : fromEvaluation(compareValues(op, a, b, emptySide));
  const texts = left.kind === "text" && right.kind === "text" ? compareTexts(op, left.value, right.value) : null;
  if (texts !== null) return texts;
  const isOrder = op !== "=" && op !== "<>";
  if (isOrder && typeof a === "object" && typeof b === "object" && a.kind === "text" && b.kind === "text" && a.value !== "" && b.value !== "" && !hasKnownOrder(a.value, b.value)) {
    return notEvaluated(`The operator ${op} needs the order of two texts. The first characters that differ are not both a plain letter, a digit, or a space, so Assist does not know their order in the rule engine.`);
  }
  return fromEvaluation(compareValues(op, a === "too long" ? left : a, b === "too long" ? right : b, emptySide));
}

// What the six operators need beside compareValues, for two texts: a date by time, and no order for spaces.
// Null when compareValues decides. Readings CONDITION_DATES and CONDITION_EMPTY_ANSWER.
function compareTexts(op: CompareOperator, left: string, right: string): Comparison | null {
  const isEquality = op === "=" || op === "<>";
  if (!isEquality && left !== "" && right !== "" && isSpaces(left) !== isSpaces(right)) {
    return notEvaluated(`One of the two values has only spaces, so the operator ${op} has no order that Assist knows.`);
  }
  const order = dateOrder(left, right);
  if (order === null) return null;
  if (typeof order === "object") return isEquality && order.isDifferent ? result(op === "<>") : notEvaluated(order.reason);
  return fromEvaluation(compareValues(op, { kind: "number", value: order }, { kind: "number", value: 0 }));
}

// The result of one operator. left is the value of the condition, right is the test value.
// emptySide is "either" only for an empty answer of the case. Reading CONDITION_EMPTY_ANSWER.
export function compare(operator: ConditionOperator, left: FormulaValue, right: FormulaValue, emptySide: EmptySide = "right"): Comparison {
  try {
    const reason = operatorReason(operator);
    if (reason !== null || !operator.known) return notEvaluated(reason ?? "Assist does not know the operator.");
    const ordered = ORDERED[operator.name];
    // Reading EMPTY_TEST_VALUE: an empty test value, on the right, compares as text.
    if (ordered) {
      const test: FormulaValue = right.kind === "text" ? { kind: "text", value: preparedTestValue(right.value) } : right;
      if (test.kind === "text" && isFormulaText(test.value)) {
        // A limit of an age is always a date, and an empty answer is less than each date.
        const isEmptyWithDate = emptySide === "either" && left.kind === "text" && left.value === "" && right.kind === "text" && readDateLimit(right.value) !== null;
        if (!isEmptyWithDate) return notEvaluated(FORMULA_REASON);
      }
      return compareInOrder(ordered, left, test, emptySide);
    }
    switch (operator.name) {
      case "Contains":
      case "Not_Contains":
        return contains(operator.name, left, right);
      case "Regular_Expression":
        return regularExpression(left, right);
      default:
        return notEvaluated(`Assist does not evaluate the operator ${operator.name}.`);
    }
  } catch {
    return notEvaluated("Assist could not compare the values.");
  }
}
