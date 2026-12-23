import { takesAnswer, type AddColumns, type AddTable, type NewTableColumn, type OpenAddTable } from "../change/one-change";
import { isBlank } from "../question-set/blank";
import { parseControlType, type ControlType } from "../question-set/control-types";
import { linkTextFor, suggestKey } from "./repeats";

// The table operations of the section call of a specification build: add-table (slice 11 Task 26), a MultiPage or a
// TableControl question with its columns, and add-columns (Task 28), more columns for such a table. This module suggests
// the settings that the specification does not give. applyChange applies the result.

// The operations as the model gives them, with no position. A setting that the specification does not give is null.
export type TableOperation = Omit<OpenAddTable, "after">;
export type ColumnsOperation = Omit<AddColumns, "after">;

// A setting of a table, and where it came from. The person can change a suggestion.
export type TableSetting<T> = { value: T; from: "specification" | "suggestion" };

export type TableSettingRecords = { keyQuestion: TableSetting<string>; linkText: TableSetting<string>; rowLimit: TableSetting<number> };

// The row limit that the Mono editor gives a new MultiPage or TableControl
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/components/MainEditor/Questions/EditQuestionModal/GeneralTab/index.jsx:63-66).
export const SUGGESTED_ROW_LIMIT = 10;

// The types that do not identify a row (multipage-key-question): the amounts, the numbers, and a tick box, which is one
// answer of a Multiple Answers question. A hidden column shows nothing that a person can identify.
const NOT_KEY_TYPES: readonly (ControlType | null)[] = ["Money", "Number", "Percentage", "Kilometre", "Metre", "Mile", "CheckBox", "Hidden"];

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
// the text is blank, because a specification has no part name. When the table has no column that takes an answer, the
// key question is empty, and applyChange refuses the table.
export function resolveTable({ question, ...place }: OpenAddTable): { change: AddTable; settings: TableSettingRecords } {
  const { columns } = question;
  const answers = columns.filter((column) => takesAnswer(column.controlType));
  const typeOf = (column: NewTableColumn) => parseControlType(column.controlType);
  const key = suggestKey(answers, (column) => typeOf(column) === "Address", (column) => !NOT_KEY_TYPES.includes(typeOf(column))) ?? answers.find(isVisible) ?? answers[0];
  const settings = {
    keyQuestion: setting(question.keyColumn, key?.formName ?? ""),
    linkText: setting(question.linkText, linkTextFor(isBlank(question.text) ? question.formName : question.text)),
    rowLimit: setting(question.rowLimit, SUGGESTED_ROW_LIMIT),
  };
  const values = { keyColumn: settings.keyQuestion.value, linkText: settings.linkText.value, rowLimit: settings.rowLimit.value };
  return { change: { ...place, question: { ...question, ...values } }, settings };
}
