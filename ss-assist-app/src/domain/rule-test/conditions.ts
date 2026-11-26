// evaluateCondition(condition, facts, context): one evaluator for each supported condition type.
// Each gives true, false, "not evaluated" with the reason, or a question for the person.
// See "Assist's reading of the rules" in docs/specs/doing/slice-3-rules-view.md. Each assumption is a reading in
// src/domain/rules/readings.ts. The evaluators read the case only through Facts. They never throw.
// A reason names questions and parameters of the rule. It never holds a case value.
import { evaluate, type AgentAnswers, type FormulaValue } from "../formula/evaluate";
import { parseFormula } from "../formula/parse";
import type { RuleCondition } from "../rules/types";
import type { Fact, Facts } from "./facts";
import { compare, operatorReason, type Comparison } from "./operators";

export type ConditionOutcome = Comparison | { kind: "question"; fields: string[] };

export type ConditionContext = {
  // The answers of the person to Agent questions, by field name.
  answers?: AgentAnswers;
  // The child form names of a table or multi-page question, in question-set order, from the Published set.
  // Undefined when Assist did not read the order.
  columns?: (table: string) => readonly string[] | undefined;
};

type NotEvaluated = Extract<Comparison, { kind: "not evaluated" }>;
type Parameters = ReadonlyMap<string, string>;

const notEvaluated = (reason: string): NotEvaluated => ({ kind: "not evaluated", reason });
const text = (value: string): FormulaValue => ({ kind: "text", value });
const isNotEvaluated = (value: unknown): value is NotEvaluated =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "not evaluated";

// Reading CONDITION_PARAMETERS: the parameters with a value, by name. A value in a parameter that the type does not
// use, or two different values of one parameter, make the condition not evaluated.
function parametersOf(condition: RuleCondition, type: string, used: readonly string[]): Parameters | NotEvaluated {
  const map = new Map<string, string>();
  for (const { name, value } of condition.parameters) {
    if (value === null || value.trim() === "") continue;
    if (name === null) return notEvaluated(`The condition has a parameter with a value and no name.`);
    // Reading GET_ANSWER.
    if (name === "TestValueHidden") {
      return notEvaluated("The condition has a TestValueHidden value. The purpose of TestValueHidden is not known, so Assist does not evaluate it.");
    }
    if (!used.includes(name)) return notEvaluated(`The parameter ${name} has a value, and Assist does not know its use for the type ${type}.`);
    const before = map.get(name);
    if (before !== undefined && before !== value) return notEvaluated(`The parameter ${name} has two values.`);
    map.set(name, value);
  }
  return map;
}

function required(parameters: Parameters, name: string): string | NotEvaluated {
  return parameters.get(name)?.trim() || notEvaluated(`The condition has no ${name}.`);
}

// A fact that is not known gives "not evaluated". Reading CONDITION_EMPTY_ANSWER.
function answerText(fact: Fact<string | null>, what: string): string | NotEvaluated {
  switch (fact.kind) {
    case "known":
      return fact.value === null ? notEvaluated(`The answer ${what} has no value.`) : fact.value;
    case "missing":
      return notEvaluated(`The case has no answer to ${what}.`);
    case "conflict":
      return notEvaluated(`The case gives two different values for ${what}. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(fact.reason ?? `Assist did not read the source of ${what}.`);
  }
}

const testValue = (condition: RuleCondition): FormulaValue => text(condition.testValue ?? "");

// Reading GET_ANSWER.
function getAnswer(condition: RuleCondition, facts: Facts, parameters: Parameters): ConditionOutcome {
  const name = required(parameters, "QuestionName");
  if (isNotEvaluated(name)) return name;
  const value = answerText(facts.answer(name), name);
  if (isNotEvaluated(value)) return value;
  return compare(condition.operator, text(value), testValue(condition));
}

// Reading MULTI_ROW_READINGS: true when any row matches, and true when every row matches.
function combineRows(outcomes: readonly Comparison[], parent: string): Comparison {
  if (outcomes.length === 0) {
    return notEvaluated(
      `${parent} has no rows. The condition is false when any row must match, and true when every row must match. Assist does not choose one reading of the rows.`,
    );
  }
  const open = outcomes.find(isNotEvaluated);
  const any = outcomes.some((item) => item.kind === "true") ? true : open ? undefined : false;
  const every = outcomes.some((item) => item.kind === "false") ? false : open ? undefined : true;
  if (any !== undefined && any === every) return { kind: any ? "true" : "false" };
  if (any !== undefined && every !== undefined) {
    return notEvaluated(
      `The condition is true for some rows of ${parent} and false for others: it is true when any row must match, and false when every row must match. Assist does not choose one reading of the rows.`,
    );
  }
  return open as NotEvaluated;
}

function rowsOf(facts: Facts, parent: string): number[] | NotEvaluated {
  const rows = facts.rowIndexes(parent);
  switch (rows.kind) {
    case "known":
      return rows.value;
    case "missing":
      return notEvaluated(`The case has no answer ${parent}_RowCount, so Assist does not know the rows of ${parent}.`);
    case "conflict":
      return notEvaluated(`The case gives two different values for a row of ${parent}. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(rows.reason ?? `Assist did not read the rows of ${parent}.`);
  }
}

// Reading ROW_COLUMN_BY_NAME: the cell of row n is the answer <parent>_<child>_Row#n.
function columnRows(condition: RuleCondition, facts: Facts, parent: string, child: string): Comparison {
  const rows = rowsOf(facts, parent);
  if (isNotEvaluated(rows)) return rows;
  const outcomes = rows.map((row) => {
    const value = answerText(facts.rowAnswer(`${parent}_${child}`, row), `${parent}_${child}_Row#${row}`);
    return isNotEvaluated(value) ? value : compare(condition.operator, text(value), testValue(condition));
  });
  return combineRows(outcomes, parent);
}

function byColumnName(condition: RuleCondition, facts: Facts, parameters: Parameters): ConditionOutcome {
  const parent = required(parameters, "QuestionName");
  if (isNotEvaluated(parent)) return parent;
  const child = required(parameters, "ColumnName");
  if (isNotEvaluated(child)) return child;
  return columnRows(condition, facts, parent, child);
}

// Reading COLUMN_INDEX: two readings of the index base, 0 and 1.
function byColumnIndex(condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext): ConditionOutcome {
  const table = required(parameters, "QuestionName");
  if (isNotEvaluated(table)) return table;
  const indexText = required(parameters, "ColumnIndex");
  if (isNotEvaluated(indexText)) return indexText;
  if (!/^\d+$/.test(indexText)) return notEvaluated("The ColumnIndex of the condition is not a whole number.");
  const columns = context.columns?.(table);
  if (columns === undefined) return notEvaluated(`Assist did not read the column order of ${table} in the Published question set.`);
  const index = Number(indexText);
  const readings = [index, index - 1].map((position) => {
    const child = columns[position];
    return child === undefined
      ? notEvaluated(`${table} has no column at ColumnIndex ${indexText} when the first column is ${index - position}.`)
      : columnRows(condition, facts, table, child);
  });
  const [fromZero, fromOne] = readings;
  if (fromZero.kind === fromOne.kind && !isNotEvaluated(fromZero)) return fromZero;
  if (!isNotEvaluated(fromZero) && !isNotEvaluated(fromOne)) {
    return notEvaluated(
      `The base of ColumnIndex changes the result: when the first column is 0 it is ${fromZero.kind}, and when the first column is 1 it is ${fromOne.kind}. No source gives the base of the index, so Assist does not choose one.`,
    );
  }
  return isNotEvaluated(fromZero) ? fromZero : (fromOne as NotEvaluated);
}

// Reading ROW_COUNT_MISSING.
function tableRowCount(condition: RuleCondition, facts: Facts, parameters: Parameters): ConditionOutcome {
  const name = required(parameters, "QuestionName");
  if (isNotEvaluated(name)) return name;
  const count = facts.rowCount(name);
  switch (count.kind) {
    case "known":
      return compare(condition.operator, { kind: "number", value: count.value }, testValue(condition));
    case "missing":
      return notEvaluated(
        `The case has no answer ${name}_RowCount. With no count, the platform walks rows 0 to 99 by trial (QuoteApi/BLL/MultiRowIterator.cs:89-90), so Assist does not know the count.`,
      );
    case "conflict":
      return notEvaluated(`The case gives two different values for ${name}_RowCount. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(count.reason ?? `Assist did not read the rows of ${name}.`);
  }
}

// Reading FORMULA_RESULT, and FORMULA_BOOLEAN_TEST_VALUE for a result of true or false.
function formula(condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext): ConditionOutcome {
  const source = required(parameters, "FormulaOne");
  if (isNotEvaluated(source)) return source;
  const parsed = parseFormula(source);
  if (!parsed.ok) return notEvaluated(`Assist cannot read the formula: ${parsed.refusal.message}`);
  const value = evaluate(parsed.tree, facts, context.answers);
  if (value.kind === "not evaluated" || value.kind === "question") return value;
  if (value.kind !== "boolean") return compare(condition.operator, value, testValue(condition));
  const test = (condition.testValue ?? "").trim().toLowerCase();
  if (test !== "true" && test !== "false") {
    return notEvaluated("The formula gives true or false, and the test value is not true or false.");
  }
  return compare(condition.operator, value, { kind: "boolean", value: test === "true" });
}

type Evaluator = {
  used: readonly string[];
  run: (condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext) => ConditionOutcome;
  // False for a type that ignores its operator. Reading ALWAYS_RUN.
  operator: boolean;
};

const BY_NAME: Evaluator = { used: ["QuestionName", "ColumnName"], run: byColumnName, operator: true };
const BY_INDEX: Evaluator = { used: ["QuestionName", "ColumnIndex"], run: byColumnIndex, operator: true };

// The eight supported types of the slice 3 spec. Parameter names from query D1 (docs/core-contract-questions.md).
const EVALUATORS: Readonly<Record<string, Evaluator>> = {
  "Always Run": { used: [], run: () => ({ kind: "true" }), operator: false },
  "Get Answer": { used: ["QuestionName"], run: getAnswer, operator: true },
  "Get Multipage Child (by name)": BY_NAME,
  "Get Table Column (by name)": BY_NAME,
  "Get Table Column": BY_INDEX,
  "Get Multipage": BY_INDEX,
  "Table Row Count": { used: ["QuestionName"], run: tableRowCount, operator: true },
  Formula: { used: ["FormulaOne"], run: formula, operator: true },
};

export const SUPPORTED_CONDITION_TYPES: readonly string[] = Object.keys(EVALUATORS);

// The outcome of one condition on the facts of one case.
export function evaluateCondition(condition: RuleCondition, facts: Facts, context: ConditionContext = {}): ConditionOutcome {
  try {
    const type = condition.conditionTypeName;
    if (type === null || type.trim() === "") return notEvaluated("The condition has no type name.");
    const evaluator = Object.hasOwn(EVALUATORS, type) ? EVALUATORS[type] : undefined;
    if (!evaluator) return notEvaluated(`Assist does not evaluate the condition type ${type}.`);
    const parameters = parametersOf(condition, type, evaluator.used);
    if (isNotEvaluated(parameters)) return parameters;
    // An operator that is never evaluated stops the condition before Assist reads a fact or asks a question.
    const reason = evaluator.operator ? operatorReason(condition.operator) : null;
    if (reason !== null) return notEvaluated(reason);
    return evaluator.run(condition, facts, parameters, context);
  } catch {
    return notEvaluated("Assist could not evaluate this condition.");
  }
}
