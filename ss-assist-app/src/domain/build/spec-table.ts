import { parseAddTable, takesAnswer, type AddTable, type NewTableColumn, type OpenAddTable } from "../change/one-change";
import { isBlank } from "../question-set/blank";
import { parseControlType, type ControlType } from "../question-set/control-types";
import type { ParseIssue } from "../question-set/parse";
import { linkTextFor, suggestKey } from "./repeats";

// The add-table operation of the page call of a specification build (slice 11 Task 26): a MultiPage or a TableControl
// question with its columns, each column with the section that it came from. This module reads the operation with the
// slice 2 reader, and suggests the settings that the specification does not give. applyChange applies the result.

// The operation as the model gives it. A setting that the specification does not give is null.
export type TableOperation = Omit<OpenAddTable, "question"> & {
  question: Omit<OpenAddTable["question"], "columns"> & { columns: (NewTableColumn & { sectionId: string })[] };
};

// A setting of a table, and where it came from. The person can change a suggestion.
export type TableSetting<T> = { value: T; from: "specification" | "suggestion" };

export type TableSettingRecords = { keyQuestion: TableSetting<string>; linkText: TableSetting<string>; rowLimit: TableSetting<number> };

// The row limit that the Mono editor gives a new MultiPage or TableControl
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/components/MainEditor/Questions/EditQuestionModal/GeneralTab/index.jsx:63-66).
export const SUGGESTED_ROW_LIMIT = 10;

// The types that do not identify a row (multipage-key-question): the amounts, the numbers, and a tick box, which is one
// answer of a Multiple Answers question. A hidden column shows nothing that a person can identify.
const NOT_KEY_TYPES: readonly (ControlType | null)[] = ["Money", "Number", "Percentage", "Kilometre", "Metre", "Mile", "CheckBox", "Hidden"];

type Read = { ok: true; change: TableOperation } | { ok: false; issues: ParseIssue[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Read the operation, without its own section id. The section id of each column comes off first, because it is not a
// field of the change.
export function readTable(value: Record<string, unknown>): Read {
  const { question } = value;
  if (!isObject(question) || !Array.isArray(question.columns)) return { ok: false, issues: [{ path: "$.question.columns", message: "expected a list" }] };
  const sectionIds: string[] = [];
  const issues: ParseIssue[] = [];
  const columns = question.columns.map((column: unknown, index) => {
    if (!isObject(column)) return column;
    const { sectionId, ...rest } = column;
    if (typeof sectionId === "string" && sectionId !== "") sectionIds[index] = sectionId;
    else issues.push({ path: `$.question.columns[${index}].sectionId`, message: "expected a string that is not empty" });
    return rest;
  });
  const parsed = parseAddTable({ ...value, question: { ...question, columns } });
  if (!parsed.ok) return { ok: false, issues: [...issues, ...parsed.issues] };
  if (issues.length > 0) return { ok: false, issues };
  const { change } = parsed;
  return { ok: true, change: { ...change, question: { ...change.question, columns: change.question.columns.map((column, index) => ({ sectionId: sectionIds[index]!, ...column })) } } };
}

function setting<T>(given: T | null, suggested: T): TableSetting<T> {
  return given === null ? { value: suggested, from: "suggestion" } : { value: given, from: "specification" };
}

// True when the column shows on at least one quote type. A flag that is absent is true.
function isVisible({ controlType, showOnFirstPremiumQuote = true, showOnMtaQuote = true, showOnRenewalQuote = true }: NewTableColumn): boolean {
  return parseControlType(controlType) !== "Hidden" && (showOnFirstPremiumQuote || showOnMtaQuote || showOnRenewalQuote);
}

// The change to apply, and the record of its settings. A value of the specification wins over a suggestion. The rules
// are multipage-key-question and multipage-link-text in docs/acturis-conventions.md. When no column qualifies as the key
// question, it is the first column that a person can see. The link text uses the text of the table, or its form name when
// the text is blank, because a specification has no part name. When the table has no column that takes an answer, the key question
// is empty, and applyChange refuses the table.
export function resolveTable({ question, ...place }: TableOperation): { change: AddTable; settings: TableSettingRecords } {
  const columns = question.columns.map(({ sectionId: _sectionId, ...column }): NewTableColumn => column);
  const answers = columns.filter((column) => takesAnswer(column.controlType));
  const typeOf = (column: NewTableColumn) => parseControlType(column.controlType);
  const key = suggestKey(answers, (column) => typeOf(column) === "Address", (column) => !NOT_KEY_TYPES.includes(typeOf(column))) ?? answers.find(isVisible) ?? answers[0];
  const settings = {
    keyQuestion: setting(question.keyColumn, key?.formName ?? ""),
    linkText: setting(question.linkText, linkTextFor(isBlank(question.text) ? question.formName : question.text)),
    rowLimit: setting(question.rowLimit, SUGGESTED_ROW_LIMIT),
  };
  const values = { keyColumn: settings.keyQuestion.value, linkText: settings.linkText.value, rowLimit: settings.rowLimit.value };
  return { change: { ...place, question: { ...question, ...values, columns } }, settings };
}
