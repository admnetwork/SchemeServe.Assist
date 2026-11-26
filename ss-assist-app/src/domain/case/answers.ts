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
export type AnswerRow = { name: string; text: string | null; value: string | null };

const CELL = /^(.+)_Row#(\d+)$/;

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
export function answerRows(answers: readonly CaseAnswer[], names: AnswerNames | null): AnswerRow[] {
  return answers.map(({ questionName, value }) => {
    let text: string | null = null;
    if (names) {
      text = names.texts.get(questionName) ?? null;
      const cell = text === null ? CELL.exec(questionName) : null;
      if (cell) text = cellText(names, cell[1], cell[2]);
    }
    return { name: questionName, text, value };
  });
}

// The rows whose question text, form name, or value holds the search text. The match is a partial match that ignores
// case. The search text is trimmed. An empty search text gives every row.
export function searchAnswers(rows: readonly AnswerRow[], text: string): AnswerRow[] {
  const term = text.trim().toLowerCase();
  if (term === "") return [...rows];
  return rows.filter((row) => [row.text, row.name, row.value].some((field) => field !== null && field.toLowerCase().includes(term)));
}
