import { isMultiRow } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";

// The names that SchemeServe can read as another name. When a condition tests ClaimsYN, Core reads the first column whose full name ends
// with "_ClaimsYN" (sameName in spec-conditions.ts). So a question and a column of a table never have such names. Core reads the name of a
// column and of a table correctly, so these two can be the same.

// questions has no table. columns has the full names, "<table>_<column>".
export type ReadNames = { questions: readonly string[]; columns: readonly string[] };

export function readNames(set: QuestionSet): ReadNames {
  const fields = set.questionPages.flatMap((page) => page.questions);
  return {
    questions: fields.flatMap(({ formName, controlType }) => (formName === null || isMultiRow(controlType) ? [] : [formName])),
    columns: fields.flatMap(({ formName, columns }) => columns.map((column) => `${formName ?? ""}_${column.formName ?? ""}`)),
  };
}

// True when a new question or column with this full name would be such a name.
export function canMisread(full: string, kind: "question" | "table" | "column", { questions, columns }: ReadNames): boolean {
  if (kind === "table") return false;
  return kind === "column" ? questions.some((name) => full.endsWith(`_${name}`)) : columns.some((name) => name.endsWith(`_${full}`));
}
