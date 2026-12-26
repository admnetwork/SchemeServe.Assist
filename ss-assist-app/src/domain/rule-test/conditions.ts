// evaluateCondition(condition, facts, context): one evaluator for each supported condition type.
// Each gives true, false, "not evaluated" with the reason, or a question for the person.
// See "Assist's reading of the rules" in docs/specs/done/slice-3-rules-view.md. Each assumption is a reading in
// src/domain/rules/readings.ts. The evaluators read the case only through Facts. They never throw.
// A reason names questions and parameters of the rule. It never holds a case value.
import { evaluate, type AgentAnswers, type FormulaValue } from "../formula/evaluate";
import { parseFormula } from "../formula/parse";
import type { RuleCondition } from "../rules/types";
import { rowAnswerName, type Fact, type Facts } from "./facts";
import { compare, operatorReason, type Comparison } from "./operators";
import { anyRow, type HasKeyColumn, type ReadRows, type RowCell } from "./rows";

export type ConditionOutcome = Comparison | { kind: "question"; fields: string[] };

// The case value that a condition read, for a condition that is true or false. The UI shows it in the trace.
// It stays in React state only: never in storage, a Source record, the conversation, or a log.
// For a multi-row condition, rows holds the rows that decided the outcome, and total counts every row. leftOut counts the
// rows that the condition does not read, because they have no answer. It is absent when the condition reads every row.
export type ConditionRead =
  | { kind: "answer"; value: string }
  | { kind: "row count"; value: number }
  | { kind: "formula"; value: string }
  | { kind: "rows"; rows: { row: number; value: string }[]; total: number; leftOut?: number };

// What an evaluator tells beside its outcome: the value that it read, and the cells of a multi-row condition.
type Seen = (read: ConditionRead, rows?: ReadRows) => void;

export type ConditionContext = {
  // The answers of the person to Agent questions, by field name.
  answers?: AgentAnswers;
  // The child form names of a table or multi-page question, in question-set order, from the Published set.
  // Undefined when Assist did not read the order.
  columns?: (table: string) => readonly string[] | undefined;
  // If a table or multi-page question has a key column in the Published set. Undefined when Assist did not read it.
  hasKeyColumn?: HasKeyColumn;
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

// Reading CONDITION_EMPTY_ANSWER: a missing answer and an answer with no value compare as an empty text.
// Nic decided on 2026-11-26. A conflict, or a fact that Assist did not read, gives "not evaluated".
function answerText(fact: Fact<string | null>, what: string): string | NotEvaluated {
  switch (fact.kind) {
    case "known":
      return fact.value ?? "";
    case "missing":
      return "";
    case "conflict":
      return notEvaluated(`The case gives two different values for ${what}. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(fact.reason ?? `Assist did not read the source of ${what}.`);
  }
}

const testValue = (condition: RuleCondition): FormulaValue => text(condition.testValue ?? "");

// Reading GET_ANSWER.
function getAnswer(condition: RuleCondition, facts: Facts, parameters: Parameters, _context: ConditionContext, seen: Seen): ConditionOutcome {
  const name = required(parameters, "QuestionName");
  if (isNotEvaluated(name)) return name;
  const value = answerText(facts.answer(name), name);
  if (isNotEvaluated(value)) return value;
  seen({ kind: "answer", value });
  return compare(condition.operator, text(value), testValue(condition));
}

// Reading ROW_COUNT_MISSING: a table with answers and no count answer. The engine walks the rows from 0, and stops at the
// first row with no value in any column. It never walks more than 100 rows.
const MAX_WALK = 100;
function walkRows(facts: Facts, parent: string, context: ConditionContext): number[] | NotEvaluated {
  const columns = context.columns?.(parent);
  if (columns === undefined) {
    return notEvaluated(
      `The case has answers of ${parent} and no answer ${parent}_RowCount. The rule engine then finds the rows from the columns of ${parent}, and Assist did not read these columns in the Published question set.`,
    );
  }
  const rows: number[] = [];
  for (let row = 0; row < MAX_WALK; row += 1) {
    const cells = columns.map((child) => facts.rowAnswer(`${parent}_${child}`, row));
    if (!cells.some((cell) => cell.kind === "conflict" || (cell.kind === "known" && cell.value !== null))) {
      const open = cells.find((cell) => cell.kind === "not-read");
      if (open?.kind === "not-read") return notEvaluated(open.reason ?? `Assist did not read the rows of ${parent}.`);
      break;
    }
    rows.push(row);
  }
  return rows;
}

function rowsOf(facts: Facts, parent: string, context: ConditionContext): number[] | NotEvaluated {
  const rows = facts.rowIndexes(parent);
  switch (rows.kind) {
    case "known":
      return rows.value;
    case "missing":
      return walkRows(facts, parent, context);
    case "conflict":
      return notEvaluated(`The case gives two different values for a row of ${parent}. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(rows.reason ?? `Assist did not read the rows of ${parent}.`);
  }
}

// The engine reads the deleted rows of a table, and the case read leaves their answers out (CA/DAL/CaseRecordsDb.cs:412).
function deletedRows(facts: Facts, parent: string): NotEvaluated | null {
  const count = facts.answer(`${parent}_DeletedRowCount`);
  if (count.kind === "missing" || (count.kind === "known" && !(Number(count.value) > 0))) return null;
  return notEvaluated(`${parent} has a deleted row. The rule engine also reads deleted rows, and the case read does not give their answers. So Assist does not know if a deleted row changes the result.`);
}

// The outcome of one multi-row condition, with the cells for the other conditions of the rule.
function rowsOutcome(table: string, cells: readonly RowCell[], total: number, seen: Seen): Comparison {
  const outcome = anyRow(cells);
  const live = cells.filter(({ row }) => row !== null);
  // The rows that decided the outcome: the rows with the same outcome as the condition.
  const rows = live.flatMap((cell) => (cell.outcome.kind === outcome.kind && cell.row !== null && cell.value !== null ? [{ row: cell.row, value: cell.value }] : []));
  const leftOut = total - live.length;
  seen({ kind: "rows", rows, total, ...(leftOut > 0 ? { leftOut } : {}) }, { table, cells });
  return outcome;
}

function rowCell(condition: RuleCondition, row: number, name: string, fact: Fact<string | null>): RowCell {
  const value = answerText(fact, rowAnswerName(name, row));
  if (isNotEvaluated(value)) return { row, value: null, outcome: value };
  return { row, value, outcome: compare(condition.operator, text(value), testValue(condition)) };
}

// Reading ROW_COLUMN_BY_NAME: the cell of row n is the answer <parent>_<child>_Row#n.
// Reading MULTI_ROW_READINGS: a row with no stored answer is left out. A stored answer with no value stays in.
function byColumnName(condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext, seen: Seen): ConditionOutcome {
  const parent = required(parameters, "QuestionName");
  if (isNotEvaluated(parent)) return parent;
  const child = required(parameters, "ColumnName");
  if (isNotEvaluated(child)) return child;
  const rows = rowsOf(facts, parent, context);
  if (isNotEvaluated(rows)) return rows;
  // The engine ignores the case of ColumnName. Without the columns of the Published set, Assist uses the name as it is.
  const column = context.columns?.(parent)?.find((item) => item.toLowerCase() === child.toLowerCase()) ?? child;
  const name = `${parent}_${column}`;
  const cells = rows.flatMap((row) => {
    const fact = facts.rowAnswer(name, row);
    return fact.kind === "missing" ? [] : [rowCell(condition, row, name, fact)];
  });
  const deleted = deletedRows(facts, parent);
  return rowsOutcome(parent, deleted ? [...cells, { row: null, value: null, outcome: deleted }] : cells, rows.length, seen);
}

// Reading COLUMN_INDEX: the first column is 0. The engine does not use the count of rows. It reads the rows from 0, and stops
// at the first row with no value.
const byColumnIndex =
  (type: "table" | "multi-page") =>
  (condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext, seen: Seen): ConditionOutcome => {
    const table = required(parameters, "QuestionName");
    if (isNotEvaluated(table)) return table;
    const indexText = required(parameters, "ColumnIndex");
    if (isNotEvaluated(indexText)) return indexText;
    if (!/^\d+$/.test(indexText)) return notEvaluated("The ColumnIndex of the condition is not a whole number.");
    const columns = context.columns?.(table);
    if (columns === undefined) return notEvaluated(`Assist did not read the column order of ${table} in the Published question set.`);
    const child = columns[Number(indexText)];
    if (child === undefined) return notEvaluated(`${table} has no column at ColumnIndex ${indexText}. The first column is 0.`);
    const rows = rowsOf(facts, table, context);
    if (isNotEvaluated(rows)) return rows;
    const name = `${table}_${child}`;
    const cells: RowCell[] = [];
    for (let row = 0; ; row += 1) {
      const fact = facts.rowAnswer(name, row);
      if (fact.kind === "missing" || (fact.kind === "known" && fact.value === null)) break;
      cells.push(rowCell(condition, row, name, fact));
      // Assist does not know if the walk stops here.
      if (fact.kind === "not-read") break;
    }
    const deleted = deletedRows(facts, table);
    const total = Math.max(rows.length, cells.length);
    if (deleted === null) return rowsOutcome(table, cells, total, seen);
    // One deleted row makes Get Table Column false, so a match is not certain. Get Multipage reads the row as any other row.
    if (type === "table") return rowsOutcome(table, cells.map((cell) => (cell.outcome.kind === "true" ? { ...cell, outcome: deleted } : cell)), total, seen);
    return rowsOutcome(table, [...cells, { row: null, value: null, outcome: deleted }], total, seen);
  };

// Reading ROW_COUNT_MISSING.
function tableRowCount(condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext, seen: Seen): ConditionOutcome {
  const name = required(parameters, "QuestionName");
  if (isNotEvaluated(name)) return name;
  const count = facts.rowCount(name);
  const compared = (value: number): Comparison => {
    seen({ kind: "row count", value });
    return compare(condition.operator, { kind: "number", value }, testValue(condition));
  };
  switch (count.kind) {
    case "known":
      return compared(count.value);
    case "missing": {
      // The walk can stop at a deleted row, which the engine walks over.
      const rows = deletedRows(facts, name) ?? walkRows(facts, name, context);
      return isNotEvaluated(rows) ? rows : compared(rows.length);
    }
    case "conflict":
      return notEvaluated(`The case gives two different values for ${name}_RowCount. Assist does not choose one.`);
    case "not-read":
      return notEvaluated(count.reason ?? `Assist did not read the rows of ${name}.`);
  }
}

// Reading FORMULA_RESULT, and FORMULA_BOOLEAN_TEST_VALUE for a result of true or false.
// A formula result as text: a date as YYYY-MM-DD, true or false in lower case.
function valueText(value: FormulaValue): string {
  switch (value.kind) {
    case "number":
      return String(value.value);
    case "text":
      return value.value;
    case "date":
      return new Date(value.value).toISOString().slice(0, 10);
    case "boolean":
      return value.value ? "true" : "false";
  }
}

function formula(condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext, seen: Seen): ConditionOutcome {
  const source = required(parameters, "FormulaOne");
  if (isNotEvaluated(source)) return source;
  const parsed = parseFormula(source);
  if (!parsed.ok) return notEvaluated(`Assist cannot read the formula: ${parsed.refusal.message}`);
  const value = evaluate(parsed.tree, facts, context.answers);
  if (value.kind === "not evaluated" || value.kind === "question") return value;
  seen({ kind: "formula", value: valueText(value) });
  if (value.kind !== "boolean") return compare(condition.operator, value, testValue(condition));
  const test = (condition.testValue ?? "").trim().toLowerCase();
  if (test !== "true" && test !== "false") {
    return notEvaluated("The formula gives true or false, and the test value is not true or false.");
  }
  return compare(condition.operator, value, { kind: "boolean", value: test === "true" });
}

type Evaluator = {
  used: readonly string[];
  run: (condition: RuleCondition, facts: Facts, parameters: Parameters, context: ConditionContext, seen: Seen) => ConditionOutcome;
  // False for a type that ignores its operator. Reading ALWAYS_RUN.
  operator: boolean;
  // True for a type that reads the rows of a table. Its evaluator gives each cell its outcome, also for an operator that
  // Assist does not evaluate, because a table with no row to read makes the condition false.
  rows?: true;
};

const BY_NAME: Evaluator = { used: ["QuestionName", "ColumnName"], run: byColumnName, operator: true, rows: true };
const byIndex = (type: "table" | "multi-page"): Evaluator => ({ used: ["QuestionName", "ColumnIndex"], run: byColumnIndex(type), operator: true, rows: true });

// The eight supported types of the slice 3 spec. Parameter names from query D1 (docs/core-contract-questions.md).
const EVALUATORS: Readonly<Record<string, Evaluator>> = {
  "Always Run": { used: [], run: () => ({ kind: "true" }), operator: false },
  "Get Answer": { used: ["QuestionName"], run: getAnswer, operator: true },
  "Get Multipage Child (by name)": BY_NAME,
  "Get Table Column (by name)": BY_NAME,
  "Get Table Column": byIndex("table"),
  "Get Multipage": byIndex("multi-page"),
  "Table Row Count": { used: ["QuestionName"], run: tableRowCount, operator: true },
  Formula: { used: ["FormulaOne"], run: formula, operator: true },
};

export const SUPPORTED_CONDITION_TYPES: readonly string[] = Object.keys(EVALUATORS);

// The outcome of one condition on the facts of one case.
export function evaluateCondition(condition: RuleCondition, facts: Facts, context: ConditionContext = {}): ConditionOutcome {
  return evaluateConditionRead(condition, facts, context).outcome;
}

// The outcome, and for a condition that is true or false, the case value that it read. Null when it read no value.
export function evaluateConditionRead(
  condition: RuleCondition,
  facts: Facts,
  context: ConditionContext = {},
): { outcome: ConditionOutcome; read: ConditionRead | null } {
  const { outcome, read } = evaluateConditionRows(condition, facts, context);
  return { outcome, read };
}

// The same, with the cells of a multi-row condition. rows is null for another type, and "not read" when Assist could not
// read the rows of the condition.
export function evaluateConditionRows(
  condition: RuleCondition,
  facts: Facts,
  context: ConditionContext = {},
): { outcome: ConditionOutcome; read: ConditionRead | null; rows: ReadRows | "not read" | null } {
  const seen: { read: ConditionRead | null; rows: ReadRows | null } = { read: null, rows: null };
  const outcome = evaluateOutcome(condition, facts, context, (read, rows) => {
    seen.read = read;
    seen.rows = rows ?? null;
  });
  const type = condition.conditionTypeName ?? "";
  const isOnRows = Object.hasOwn(EVALUATORS, type) && EVALUATORS[type]!.rows === true;
  return { outcome, read: outcome.kind === "true" || outcome.kind === "false" ? seen.read : null, rows: isOnRows ? (seen.rows ?? "not read") : null };
}

function evaluateOutcome(condition: RuleCondition, facts: Facts, context: ConditionContext, seen: Seen): ConditionOutcome {
  try {
    const type = condition.conditionTypeName;
    if (type === null || type.trim() === "") return notEvaluated("The condition has no type name.");
    const evaluator = Object.hasOwn(EVALUATORS, type) ? EVALUATORS[type] : undefined;
    if (!evaluator) return notEvaluated(`Assist does not evaluate the condition type ${type}.`);
    const parameters = parametersOf(condition, type, evaluator.used);
    if (isNotEvaluated(parameters)) return parameters;
    // An operator that is never evaluated stops the condition before Assist reads a fact or asks a question.
    const reason = evaluator.operator && !evaluator.rows ? operatorReason(condition.operator) : null;
    if (reason !== null) return notEvaluated(reason);
    return evaluator.run(condition, facts, parameters, context, seen);
  } catch {
    return notEvaluated("Assist could not evaluate this condition.");
  }
}
