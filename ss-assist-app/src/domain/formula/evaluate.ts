// evaluate(tree, facts): the value of a parsed formula, "not evaluated" with the reason, or a question for the person.
// See "The formula subset" and "Assist's reading of the rules" in docs/specs/done/slice-3-rules-view.md.
// The evaluator is a pure function. It reads the case only through the Facts interface. It has no knowledge of rules.
// It never throws: a fault gives "not evaluated". Each assumption is a reading in src/domain/rules/readings.ts.
import type { Fact, Facts, MatrixField } from "../rule-test/facts";
import { RECORD_FIELDS } from "../rule-test/record-fields";
import type { ArithmeticOperator, CompareOperator, FormulaNode, Reference } from "./parse";

export type FormulaValue =
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  // Milliseconds since 1970-01-01 UTC. Reading FORMULA_DATES. written is the text of the case, which the trace shows.
  | { kind: "date"; value: number; written?: string }
  | { kind: "boolean"; value: boolean };

export type Evaluation =
  | FormulaValue
  | { kind: "not evaluated"; reason: string }
  // [Agent.Field]: the person must give each field. The answer can change the result.
  | { kind: "question"; fields: string[] };

// The answers of the person to Agent questions, by field name.
export type AgentAnswers = ReadonlyMap<string, string>;

type NotEvaluated = Extract<Evaluation, { kind: "not evaluated" }>;
type Question = Extract<Evaluation, { kind: "question" }>;

const notEvaluated = (reason: string): NotEvaluated => ({ kind: "not evaluated", reason });
const bool = (value: boolean): FormulaValue => ({ kind: "boolean", value });


// The words for the kind of a value, for a reason.
function kindWords(value: FormulaValue): string {
  switch (value.kind) {
    case "number":
      return "a number";
    case "text":
      return "a text";
    case "date":
      return "a date";
    case "boolean":
      return "true or false";
  }
}

const isValue = (result: Evaluation): result is FormulaValue => result.kind !== "not evaluated" && result.kind !== "question";

// Reading FORMULA_TEXT_AS_NUMBER: a text is a number when, with no space at the start or end, it is digits with an
// optional minus sign and an optional decimal part. A thousands separator makes it a text that is not a number.
function textNumber(text: string): number | undefined {
  const trimmed = text.trim();
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : undefined;
}

function asNumber(value: FormulaValue): number | undefined {
  if (value.kind === "number") return value.value;
  if (value.kind === "text") return textNumber(value.value);
  return undefined;
}

// Reading FORMULA_DATES: year-month-day, with an optional time and an optional zone. A text with no zone is UTC.
const DATE_FORM = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,7}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export function parseDate(text: string): number | undefined {
  const match = DATE_FORM.exec(text.trim());
  if (!match) return undefined;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part) => (part === undefined ? 0 : Number(part)));
  const fraction = match[7] === undefined ? 0 : Number(`0.${match[7]}`) * 1000;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const local = Date.UTC(year, month - 1, day, hour, minute, second) + fraction;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return undefined;
  const zone = match[8];
  if (zone === undefined || zone === "Z") return local;
  const sign = zone.startsWith("-") ? -1 : 1;
  const offset = (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6))) * 60_000;
  return local - sign * offset;
}

// The text form of a reference, for a reason. The form never holds a case value.
function referenceText(reference: Reference): string {
  switch (reference.kind) {
    case "answer":
      return `[${reference.name}_${reference.date ? "DateValue" : "Value"}]`;
    case "matrix":
      return `[${reference.name}_${reference.value}]`;
    case "row":
      return `[${reference.name}_Row#${reference.row}_${reference.column}]`;
    case "bare":
      return `[${reference.name}]`;
    case "row-count":
      return `[${reference.name}_RowCount]`;
    case "record":
      return `[Record.${reference.field}]`;
    case "now":
      return "[Now]";
    case "risk-group-insurer":
      return `[RiskGroup_${reference.riskGroup}.Insurer.Name]`;
    case "policy":
      return `[Policy.${reference.field}]`;
    case "agent":
      return `[Agent.${reference.field}]`;
  }
}

// A fact that is not known gives "not evaluated". missing is the reason when the case does not hold the fact.
function factValue<T>(fact: Fact<T>, what: string, missing: string): T | NotEvaluated {
  switch (fact.kind) {
    case "known":
      return fact.value;
    case "missing":
      return notEvaluated(missing);
    case "conflict":
      return notEvaluated(`The case gives two different values for ${what}. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(fact.reason ?? `Assist did not read the source of ${what}.`);
  }
}

const isNotEvaluated = (value: unknown): value is NotEvaluated =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "not evaluated";

// An answer text as a text, or as a date for a DateValue reference.
// Reading FORMULA_EMPTY_ANSWER: an answer with no value is not evaluated.
function answerValue(fact: Fact<string | null>, what: string, missing: string, date: boolean): Evaluation {
  const value = factValue(fact, what, missing);
  if (isNotEvaluated(value)) return value;
  if (value === null) return notEvaluated(`The answer ${what} has no value.`);
  return date ? dateFromText(value, what) : { kind: "text", value };
}

function dateFromText(text: string, what: string): Evaluation {
  const time = parseDate(text);
  return time === undefined ? notEvaluated(`The value of ${what} is not a date in the form year-month-day.`) : { kind: "date", value: time, written: text };
}

function matrixNumber(fact: Fact<number | null>, what: string, field: MatrixField): Evaluation {
  const missing = `The matrix has no ${field} value for ${what}.`;
  const value = factValue(fact, what, missing);
  if (isNotEvaluated(value)) return value;
  return value === null ? notEvaluated(missing) : number(value);
}

const MATRIX_COLUMNS: ReadonlyMap<string, MatrixField> = new Map([
  ["Cover", "cover"],
  ["Result", "result"],
  ["Rate", "rate"],
]);

function reference(ref: Reference, facts: Facts, answers: AgentAnswers): Evaluation {
  const what = referenceText(ref);
  switch (ref.kind) {
    case "answer":
      return answerValue(facts.answer(ref.name), what, `The case has no answer to ${what}.`, ref.date);
    case "bare":
      // Reading BARE_QUESTION_REFERENCE.
      return answerValue(facts.answer(ref.name), what, `The case has no answer to ${what}.`, false);
    case "row-count":
      // Reading ROW_COUNT_REFERENCE.
      return answerValue(facts.answer(`${ref.name}_RowCount`), what, `The case has no answer to ${what}.`, false);
    case "matrix": {
      const field = MATRIX_COLUMNS.get(ref.value);
      return field ? matrixNumber(facts.matrixValue(ref.name, field), what, field) : notEvaluated(`Assist cannot read ${what}.`);
    }
    case "row": {
      // Reading FORMULA_ROW_COLUMN.
      const field = MATRIX_COLUMNS.get(ref.column);
      if (field) return matrixNumber(facts.matrixRowValue(ref.name, ref.row, field), what, field);
      if (ref.column === "Value" || ref.column === "DateValue") {
        return answerValue(facts.rowAnswer(ref.name, ref.row), what, `The case has no answer to ${what}.`, ref.column === "DateValue");
      }
      return notEvaluated(`No source says what the row column ${ref.column} of ${what} holds. Assist reads the columns Value, DateValue, Cover, Result, and Rate only.`);
    }
    case "record": {
      // Reading FORMULA_RECORD_FIELDS: each field by the kind of its Core type.
      const kind = RECORD_FIELDS[ref.field].kind;
      if (kind === "list") return notEvaluated(`${what} is a list. The formula subset reads one value only.`);
      const value = factValue(facts.record(ref.field), what, `The case record has no ${ref.field}.`);
      if (isNotEvaluated(value)) return value;
      if (kind === "date" && typeof value === "string") return dateFromText(value, what);
      if (kind === "text" && typeof value === "string") return { kind: "text", value };
      if (kind === "number" && typeof value === "number") return number(value);
      if (kind === "boolean" && typeof value === "boolean") return bool(value);
      return notEvaluated(`The value of ${what} is not of the kind of the case record field.`);
    }
    case "now": {
      // Reading FORMULA_DATES: [Now] is the time of the test.
      const time = facts.now().getTime();
      return Number.isFinite(time) ? { kind: "date", value: time } : notEvaluated("The time of the test is not a valid date.");
    }
    case "risk-group-insurer": {
      const value = factValue(facts.riskGroupInsurerName(ref.riskGroup), what, `Risk group ${ref.riskGroup} is not on the case.`);
      return isNotEvaluated(value) ? value : { kind: "text", value };
    }
    case "policy": {
      // Reading FORMULA_POLICY_DATE: the record inception date.
      const value = factValue(facts.record("InceptionDate"), what, "The case record has no InceptionDate.");
      if (isNotEvaluated(value)) return value;
      return typeof value === "string" ? dateFromText(value, what) : notEvaluated(`The value of ${what} is not a date in the form year-month-day.`);
    }
    case "agent": {
      const answer = answers.get(ref.field);
      return answer === undefined ? { kind: "question", fields: [ref.field] } : { kind: "text", value: answer };
    }
    default:
      return notEvaluated("This reference is not in the formula subset.");
  }
}

function number(value: number): Evaluation {
  return Number.isFinite(value) ? { kind: "number", value } : notEvaluated("The result is not a finite number.");
}

// The results of the operands, or the first result that stops them. "Not evaluated" stops them before a question,
// because no answer of the person can give a value. The fields of each question are joined.
function operands(results: readonly Evaluation[]): FormulaValue[] | NotEvaluated | Question {
  const open = results.find((result) => result.kind === "not evaluated");
  if (open) return open as NotEvaluated;
  const questions = results.filter((result): result is Question => result.kind === "question");
  if (questions.length > 0) return question(questions);
  return results as FormulaValue[];
}

function question(questions: readonly Question[]): Question {
  return { kind: "question", fields: [...new Set(questions.flatMap((item) => item.fields))] };
}

// A number for arithmetic and for MIN, MAX, and FLOOR. Reading FORMULA_TEXT_AS_NUMBER.
function numberOperand(value: FormulaValue, user: string): number | NotEvaluated {
  const result = asNumber(value);
  if (result !== undefined) return result;
  const kind = value.kind === "text" ? "a text that is not a number" : kindWords(value);
  return notEvaluated(`${user} needs numbers. It cannot use ${kind}.`);
}

// Reading FORMULA_ARITHMETIC.
function arithmetic(op: ArithmeticOperator, left: FormulaValue, right: FormulaValue): Evaluation {
  const a = numberOperand(left, `The operator ${op}`);
  if (isNotEvaluated(a)) return a;
  const b = numberOperand(right, `The operator ${op}`);
  if (isNotEvaluated(b)) return b;
  switch (op) {
    case "+":
      return number(a + b);
    case "-":
      return number(a - b);
    case "*":
      return number(a * b);
    case "/":
      return b === 0 ? notEvaluated("The formula divides by zero.") : number(a / b);
    default:
      return notEvaluated("The arithmetic operator is not in the formula subset.");
  }
}

function order(op: CompareOperator, sign: number): boolean {
  switch (op) {
    case "=":
      return sign === 0;
    case "<>":
      return sign !== 0;
    case "<":
      return sign < 0;
    case ">":
      return sign > 0;
    case "<=":
      return sign <= 0;
    case ">=":
      return sign >= 0;
    default:
      // A tree that is not from the parser. evaluate() catches it.
      throw new Error("The comparison operator is not in the formula subset.");
  }
}

const sign = <T extends number | string>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

// The text of a value for the text reading. A number gives its shortest decimal form, such as 500 or 0.5.
export const asText = (value: FormulaValue): string => (value.kind === "text" ? value.value : String(value.value));

const yesNo = (value: boolean) => (value ? "true" : "false");

const isOrdered = (op: CompareOperator) => op !== "=" && op !== "<>";

const isEmptyText = (value: FormulaValue) => value.kind === "text" && value.value === "";

const numberWords = (value: FormulaValue, number: number | undefined) =>
  value.kind === "number" ? "a number" : number === undefined ? "a text that is not a number" : "a text that reads as a number";

// Compare two values. Task 13's operators use the same rule.
// Reading FORMULA_TWO_READINGS: when one side is an empty text, the sides compare as text (reading EMPTY_TEST_VALUE).
// When both sides read as numbers, they compare as numbers only. Otherwise they
// compare as text, with two readings of case. When exact case and case ignored give two outcomes, the comparison is
// not evaluated, and the reason names open question 23. Assist never chooses one reading.
// emptySide: "either" for a formula, where "" can be on each side. "right" for a condition, where only the test
// value on the right is in the decision. A condition on an empty answer also uses "either" (reading CONDITION_EMPTY_ANSWER).
export type EmptySide = "either" | "right";

export function compareValues(op: CompareOperator, left: FormulaValue, right: FormulaValue, emptySide: EmptySide = "either"): Evaluation {
  if (left.kind === "boolean" || right.kind === "boolean") {
    if (left.kind !== right.kind) return notEvaluated(`The operator ${op} cannot compare ${kindWords(left)} with ${kindWords(right)}.`);
    if (isOrdered(op)) return notEvaluated(`The operator ${op} cannot order true or false.`);
    return bool(order(op, left.value === right.value ? 0 : 1));
  }
  // Reading FORMULA_DATES: two dates compare by time. A date compares with no other kind.
  if (left.kind === "date" || right.kind === "date") {
    if (left.kind !== right.kind) return notEvaluated(`The operator ${op} cannot compare ${kindWords(left)} with ${kindWords(right)}.`);
    return bool(order(op, sign(left.value, right.value)));
  }
  // Reading EMPTY_TEST_VALUE: a number or a text compares with an empty text as text. Every other text is after
  // the empty text, and the case readings agree.
  if (isEmptyText(right) || (emptySide === "either" && isEmptyText(left))) return bool(order(op, sign(asText(left), asText(right))));
  // Reading FORMULA_TEXT_AS_NUMBER.
  const a = asNumber(left);
  const b = asNumber(right);
  if (a !== undefined && b !== undefined) return bool(order(op, sign(a, b)));
  // A value that reads as a number and a text that does not have no order that a source gives.
  if (isOrdered(op) && (a !== undefined || b !== undefined)) {
    return notEvaluated(`The operator ${op} cannot order ${numberWords(left, a)} with ${numberWords(right, b)}.`);
  }
  // Reading FORMULA_TEXT_ORDER for the text readings.
  const leftText = asText(left);
  const rightText = asText(right);
  const exact = order(op, sign(leftText, rightText));
  const ignored = order(op, sign(leftText.toLowerCase(), rightText.toLowerCase()));
  if (exact !== ignored) {
    return notEvaluated(
      `The case of the text changes the result: with exact case it is ${yesNo(exact)}, and with case ignored it is ${yesNo(ignored)}. ` +
        "The case of a comparison is open question 23, so Assist does not choose one.",
    );
  }
  return bool(exact);
}

// Reading FORMULA_LOGIC: a false side decides AND, and a true side decides OR, also when the other side is not
// evaluated. A side with a value that is not true or false stops AND and OR, because the platform may refuse it.
// When no side decides, a question comes before "not evaluated", because the answer can decide.
function logic(op: "AND" | "OR", left: Evaluation, right: Evaluation): Evaluation {
  const wrong = [left, right].find((side) => isValue(side) && side.kind !== "boolean");
  if (wrong && isValue(wrong)) return notEvaluated(`${op} needs true or false. It cannot use ${kindWords(wrong)}.`);
  const sides = [left, right].map((side) => (side.kind === "boolean" ? side.value : (side as NotEvaluated | Question)));
  const decider = op === "AND" ? false : true;
  if (sides.some((side) => side === decider)) return bool(decider);
  if (sides.every((side) => typeof side === "boolean")) return bool(!decider);
  const questions = sides.filter((side): side is Question => typeof side === "object" && side.kind === "question");
  if (questions.length > 0) return question(questions);
  return sides.find((side): side is NotEvaluated => typeof side === "object" && side.kind === "not evaluated") as NotEvaluated;
}

function call(node: Extract<FormulaNode, { kind: "call" }>, facts: Facts, answers: AgentAnswers): Evaluation {
  if (node.name === "IF") {
    if (node.args.length !== 3) return notEvaluated("IF needs three arguments.");
    // Reading FORMULA_LOGIC: IF evaluates only the value that the test chooses.
    const test = evaluateNode(node.args[0], facts, answers);
    if (!isValue(test)) return test;
    if (test.kind !== "boolean") return notEvaluated(`IF needs true or false as its test. It cannot use ${kindWords(test)}.`);
    return evaluateNode(test.value ? node.args[1] : node.args[2], facts, answers);
  }
  if (node.name !== "MIN" && node.name !== "MAX" && node.name !== "FLOOR") return notEvaluated("This function is not in the formula subset.");
  if (node.args.length === 0 || (node.name === "FLOOR" && node.args.length !== 1)) return notEvaluated(`${node.name} has the wrong number of arguments.`);
  const values = operands(node.args.map((arg) => evaluateNode(arg, facts, answers)));
  if (!Array.isArray(values)) return values;
  const numbers: number[] = [];
  for (const value of values) {
    const item = numberOperand(value, node.name);
    if (isNotEvaluated(item)) return item;
    numbers.push(item);
  }
  if (node.name === "FLOOR") return number(Math.floor(numbers[0]));
  return number(node.name === "MIN" ? Math.min(...numbers) : Math.max(...numbers));
}

function dateLiteral(text: string): Evaluation {
  // Reading FORMULA_DATES: a date literal is midnight UTC of that day.
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? parseDate(text) : undefined;
  return time === undefined ? notEvaluated("The date is not a real date in the form year-month-day.") : { kind: "date", value: time };
}

function evaluateNode(node: FormulaNode, facts: Facts, answers: AgentAnswers): Evaluation {
  switch (node.kind) {
    case "number":
      return number(node.value);
    case "text":
      return { kind: "text", value: node.value };
    case "date":
      return dateLiteral(node.text);
    case "reference":
      return reference(node.reference, facts, answers);
    case "has-endorsement": {
      const fact = facts.hasEndorsement(node.identifier);
      // facts.ts gives a conflict when exact case and case ignored give two outcomes.
      if (fact.kind === "conflict") {
        return notEvaluated(
          "The case of the endorsement identifier changes the result. The case of a comparison is open question 23, so Assist does not choose one.",
        );
      }
      const value = factValue(fact, "the endorsements of the case", "The case has no list of endorsements.");
      return isNotEvaluated(value) ? value : bool(value);
    }
    case "compare":
    case "arithmetic": {
      const values = operands([evaluateNode(node.left, facts, answers), evaluateNode(node.right, facts, answers)]);
      if (!Array.isArray(values)) return values;
      return node.kind === "compare" ? compareValues(node.op, values[0], values[1]) : arithmetic(node.op, values[0], values[1]);
    }
    case "logic":
      return logic(node.op, evaluateNode(node.left, facts, answers), evaluateNode(node.right, facts, answers));
    case "call":
      return call(node, facts, answers);
    default:
      return notEvaluated("This part of the formula is not in the formula subset.");
  }
}

// The value of a parsed formula. answers holds the answers of the person to Agent questions.
export function evaluate(tree: FormulaNode, facts: Facts, answers: AgentAnswers = new Map()): Evaluation {
  try {
    const result = evaluateNode(tree, facts, answers);
    // A fault in a tree that is not from the parser can give a result with no reason. Never show it.
    if (result === undefined || result === null || typeof result !== "object") return notEvaluated("Assist could not evaluate this formula.");
    return result;
  } catch {
    // A tree that is not from the parser, a tree too deep for the call stack, or facts that fail.
    return notEvaluated("Assist could not evaluate this formula.");
  }
}

// One value that a formula read from the case, the test, or the person: the node that names it, and its value.
export type FormulaRead = { node: FormulaNode; value: FormulaValue };

// The nodes that the evaluation reads, in the order of the formula. An IF reads its test and the chosen side only, and each
// other node reads all of its parts, as in evaluateNode.
function readNodes(node: FormulaNode, facts: Facts, answers: AgentAnswers): FormulaNode[] {
  const inside = (parts: readonly FormulaNode[]) => parts.flatMap((part) => readNodes(part, facts, answers));
  switch (node.kind) {
    case "reference":
    case "has-endorsement":
      return [node];
    case "compare":
    case "arithmetic":
    case "logic":
      return inside([node.left, node.right]);
    case "call": {
      if (node.name !== "IF") return inside(node.args);
      const test = evaluateNode(node.args[0], facts, answers);
      return test.kind === "boolean" ? inside([node.args[0], test.value ? node.args[1] : node.args[2]]) : inside([node.args[0]]);
    }
    default:
      return [];
  }
}

// The values that evaluate read for a tree that has a value, one time each. The trace of the rule test names them.
export function readValues(tree: FormulaNode, facts: Facts, answers: AgentAnswers = new Map()): FormulaRead[] {
  const seen = new Set<string>();
  return readNodes(tree, facts, answers).flatMap((node) => {
    const key = JSON.stringify(node);
    if (seen.has(key)) return [];
    seen.add(key);
    const value = evaluateNode(node, facts, answers);
    return isValue(value) ? [{ node, value }] : [];
  });
}

// A formula value as text: a date as the case has it, or as YYYY-MM-DD with its time in UTC. True or false is in lower case.
export function valueText(value: FormulaValue): string {
  switch (value.kind) {
    case "number":
      return String(value.value);
    case "text":
      return value.value;
    case "date":
      return value.written ?? new Date(value.value).toISOString().replace("T00:00:00.000Z", "").replace(/T(\d{2}:\d{2}).*/, " $1 UTC");
    case "boolean":
      return value.value ? "true" : "false";
  }
}
