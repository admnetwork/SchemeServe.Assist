import { questionTextIndex } from "../rules/question-text";
import type { QuestionTexts } from "../rules/words";
import type { QuestionSet } from "../question-set/types";
import type { CaseAnswer } from "../rule-test/case";

// The answers of a case with the question text of the Published question set. Code only, in the browser.
// A table answer comes as one answer for each cell, named "<Parent>_<Child>_Row#<n>". Rows start at 0
// (docs/core-contract-questions.md, the answer on multi-row names). The row keeps that name as it is.
// The rows stay in React state. Nothing here writes to browser storage or to a log.

export type AnswerNames = {
  // The text of each question form name and each "<question>_<column>" name. See questionTextIndex.
  texts: QuestionTexts;
  // The question form name of each "<question>_<column>" name.
  parents: ReadonlyMap<string, string>;
};

// text is null when no question of the set matches the name. The UI then shows the form name only.
// deleted is true for the cells of a deleted table row and for the flag of that row. See deletedRowKeys.
export type AnswerRow = { name: string; text: string | null; value: string | null; deleted: boolean };

const CELL = /^(.+)_Row#(\d+)$/;

// Core flags a deleted table row with the answer "<Parent>_DeletedTableRow_Row#<n>" and the value true.
// Core matches the name without case and reads the value with Convert.ToBoolean
// (../SchemeServe.Core, SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1314-1320).
// GetQuestionName builds the name "<Parent>_<Child>" (CaseRecordCreationService.cs:2109-2134) and adds the row
// suffix "_Row#<n>" (:2148-2150). The suffix is TABLE_ROW_SUFFIX (QuestionSetsApi/Models/SchemeServeObjects/TableChild.cs:5).
// Core keeps the cells of that row, and they can still come in the answers of the record.
const DELETED_ROW = /^(.+)_DeletedTableRow_Row#(\d+)$/i;

// The key of a table row: the parent form name in lower case and the row number.
function rowKey(parent: string, row: string): string {
  return `${parent.toLowerCase()}#${Number(row)}`;
}

// The keys of the rows that Core flags as deleted. A flag with the value false keeps its row.
function deletedRowKeys(answers: readonly CaseAnswer[]): Set<string> {
  const keys = new Set<string>();
  for (const { questionName, value } of answers) {
    const flag = DELETED_ROW.exec(questionName);
    if (flag && value !== null && value.trim().toLowerCase() === "true") keys.add(rowKey(flag[1], flag[2]));
  }
  return keys;
}

// Any row name, without case, as Core compares the names.
const ANY_ROW = /^(.+)_Row#(\d+)$/i;

// True when the name is a cell or the flag of a deleted row.
// With a question set, the parent of a cell comes from names.parents. This keeps a deleted row of "Vehicle" off
// the cells of a table "Vehicle_Drivers".
// Without a question set, or for a column that the set does not have, such as a column of an older set version,
// a cell name that starts with "<Parent>_" and ends with "_Row#<n>" belongs to the row.
// That scan can mark a cell of a table whose name starts with the name of another table and "_".
function inDeletedRow(name: string, deleted: ReadonlySet<string>, names: AnswerNames | null): boolean {
  if (deleted.size === 0) return false;
  const flag = DELETED_ROW.exec(name);
  if (flag) return deleted.has(rowKey(flag[1], flag[2]));
  const cell = ANY_ROW.exec(name);
  if (!cell) return false;
  const parent = names?.parents.get(cell[1]);
  if (parent !== undefined) return deleted.has(rowKey(parent, cell[2]));
  const parts = cell[1].split("_");
  for (let end = 1; end < parts.length; end += 1) {
    if (deleted.has(rowKey(parts.slice(0, end).join("_"), cell[2]))) return true;
  }
  return false;
}

export function answerNames(set: QuestionSet, toPlain: (html: string) => string): AnswerNames {
  const parents = new Map<string, string>();
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      if (question.formName === null) continue;
      for (const column of question.columns) {
        if (column.formName !== null) parents.set(`${question.formName}_${column.formName}`, question.formName);
      }
    }
  }
  return { texts: questionTextIndex(set, toPlain), parents };
}

// The text of a cell: the parent text, the row, and the column text, such as "Stock items, row 0, Description".
// A cell whose column the set does not have gets no text.
function cellText(names: AnswerNames, column: string, row: string): string | null {
  const parent = names.parents.get(column);
  if (parent === undefined) return null;
  const parentText = names.texts.get(parent);
  const columnText = names.texts.get(column);
  if (parentText === undefined && columnText === undefined) return null;
  return [parentText ?? parent, `row ${row}`, columnText ?? column.slice(parent.length + 1)].join(", ");
}

// One row for each answer, in the order of the answers. names is null when Assist has no question set.
// A deleted table row keeps its rows and its "row <n>" text. Only deleted marks it.
export function answerRows(answers: readonly CaseAnswer[], names: AnswerNames | null): AnswerRow[] {
  const deleted = deletedRowKeys(answers);
  return answers.map(({ questionName, value }) => {
    let text: string | null = null;
    if (names) {
      text = names.texts.get(questionName) ?? null;
      const cell = text === null ? CELL.exec(questionName) : null;
      if (cell) text = cellText(names, cell[1], cell[2]);
    }
    return { name: questionName, text, value, deleted: inDeletedRow(questionName, deleted, names) };
  });
}

// The rows whose question text, form name, or value holds the search text. The match is a partial match that ignores
// case. The search text is trimmed. An empty search text gives every row.
export function searchAnswers(rows: readonly AnswerRow[], text: string): AnswerRow[] {
  const term = text.trim().toLowerCase();
  if (term === "") return [...rows];
  return rows.filter((row) => [row.text, row.name, row.value].some((field) => field !== null && field.toLowerCase().includes(term)));
}

// The count of the answers that are table cells: each name that ends with "_Row#<n>". The flag of a deleted row counts too,
// because Core sends it as a cell of the row. The answers source of artboard C03 shows this count.
export function tableCellCount(answers: readonly CaseAnswer[]): number {
  return answers.filter((answer) => ANY_ROW.test(answer.questionName)).length;
}
