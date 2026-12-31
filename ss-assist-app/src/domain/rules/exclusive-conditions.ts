// conditionsExclude(a, b): true when no case can make every condition of both rules true. Reading EXCLUSIVE_EQUAL_TESTS.
// The function reads one form only: each rule has an Equal_To test of the same answer, with a different fixed value.
// Each other form gives false, so a check that uses it keeps its warning.
//
// The contract from Core (../SchemeServe.Core, read only):
// - The operator names: SchemeServe.RulesApi/Models/RuleCondition.cs:15-30. The test value is a string (:41).
// - The type name and the parameters of a listed condition: RuleCondition.cs:77-78. A parameter is a name and a
//   value (SchemeServe.RulesApi/Models/ParameterValue.cs:16-20).
// - Core has no source for the rule engine. The parameter names of each type come from query D1:
//   Get Answer names its question in QuestionName, and Formula holds its formula in FormulaOne
//   (docs/core-contract-questions.md:519, :521). How Equal_To compares is reading CONDITION_OPERATORS.
import { parseFormula, type FormulaNode } from "../formula/parse";
import { meaningParameters } from "./hidden-test-value";
import type { Rule, RuleCondition } from "./types";

// An Equal_To test of the answer of one question with a fixed value.
export type FixedEqualTest = { question: string; value: string };

// The parameters with a value. Null when a parameter with a value has no name, when a parameter that the type does
// not use has a value, or when one parameter has two values. Reading CONDITION_PARAMETERS.
function parametersOf(condition: RuleCondition, used: string): string | null {
  let found: string | null = null;
  for (const { name, value } of meaningParameters(condition)) {
    if (value === null || value.trim() === "") continue;
    if (name !== used) return null;
    if (found !== null && found !== value) return null;
    found = value;
  }
  return found;
}

function isEqualTo(condition: RuleCondition): boolean {
  return condition.operator.known && condition.operator.name === "Equal_To";
}

function literal(node: FormulaNode): string | null {
  if (node.kind === "text") return node.value;
  if (node.kind === "number") return node.text;
  return null;
}

// [Name_Value] reads the answer that Get Answer reads with QuestionName Name. A bare [Name] is left out, because the
// corpus says that it usually fails or reads the wrong value (formula/parse.ts). [Name_DateValue] compares as a date.
function answerName(node: FormulaNode): string | null {
  if (node.kind !== "reference" || node.reference.kind !== "answer" || node.reference.date) return null;
  return node.reference.name;
}

// A Formula condition that is a plain equal test: the formula is one "=" between an answer and a literal, and the
// condition tests it with Equal_To and the test value true (reading FORMULA_BOOLEAN_TEST_VALUE).
function formulaTest(condition: RuleCondition): FixedEqualTest | null {
  if ((condition.testValue ?? "").trim().toLowerCase() !== "true") return null;
  const source = parametersOf(condition, "FormulaOne");
  if (source === null) return null;
  const parsed = parseFormula(source);
  if (!parsed.ok || parsed.tree.kind !== "compare" || parsed.tree.op !== "=") return null;
  const { left, right } = parsed.tree;
  const question = answerName(left) ?? answerName(right);
  const value = answerName(left) !== null ? literal(right) : literal(left);
  return question === null || value === null ? null : { question, value };
}

// Reading GET_ANSWER. A TestValueHidden value that is not the test value gives null.
function getAnswerTest(condition: RuleCondition): FixedEqualTest | null {
  if (condition.testValue === null) return null;
  const question = parametersOf(condition, "QuestionName")?.trim();
  return question ? { question, value: condition.testValue } : null;
}

// The fixed equal test of a condition, or null for any other condition.
export function fixedEqualTest(condition: RuleCondition): FixedEqualTest | null {
  if (!isEqualTo(condition)) return null;
  if (condition.conditionTypeName === "Get Answer") return getAnswerTest(condition);
  if (condition.conditionTypeName === "Formula") return formulaTest(condition);
  return null;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
// A value that a date reading can make equal to another text, such as 2026-01-01 and 2026-1-1.
const DATE_LIKE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/;
// A month name, in full or in short form. A date reading can make such a value equal to another text.
const MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/i;

// True when no answer can equal both values under any reading that Assist knows. An empty value, a date, case, and
// the spaces at the ends can make two texts equal. Two numbers differ when their values differ
// (reading FORMULA_TEXT_AS_NUMBER). A number and a text with a digit, such as 1 and 1,0, keep the doubt.
// Two texts that Date.parse accepts both, or a text with a month name, keep the doubt: a date reading can make them
// equal. Two texts differ only when their lower case and their upper case both differ after NFC, so that a case rule
// such as the upper case of "ß" ("SS") cannot make them equal.
export function valuesDiffer(a: string, b: string): boolean {
  const x = a.trim().normalize("NFC");
  const y = b.trim().normalize("NFC");
  if (x === "" || y === "") return false;
  if (DATE_LIKE.test(x) || DATE_LIKE.test(y)) return false;
  const xNumber = NUMBER.test(x);
  const yNumber = NUMBER.test(y);
  if (xNumber && yNumber) return Number(x) !== Number(y);
  if (xNumber !== yNumber && /\d/.test(xNumber ? y : x)) return false;
  // The numbers come first, because Date.parse also accepts a plain number such as 1.
  if (!Number.isNaN(Date.parse(x)) && !Number.isNaN(Date.parse(y))) return false;
  if (MONTH.test(x) || MONTH.test(y)) return false;
  return x.toLowerCase() !== y.toLowerCase() && x.toUpperCase() !== y.toUpperCase();
}

// Reading ALL_CONDITIONS: a rule fires only when every condition is true. So two rules cannot both fire when each
// tests the same answer with Equal_To for a different fixed value, and the answer does not change during the run.
// The questions where the two rules differ in this way, each once, in the order of the conditions of a.
export function decidingQuestions(a: Rule, b: Rule): string[] {
  const tests = (rule: Rule) => rule.conditions.map(fixedEqualTest).filter((test) => test !== null);
  const other = tests(b);
  const questions = tests(a)
    .filter((left) => other.some((right) => left.question === right.question && valuesDiffer(left.value, right.value)))
    .map((test) => test.question);
  return [...new Set(questions)];
}

export function conditionsExclude(a: Rule, b: Rule): boolean {
  return decidingQuestions(a, b).length > 0;
}
