import { hasText } from "../../question-set/blank";
import { parseControlType } from "../../question-set/control-types";
import { pageLabel, questionLabel, SAVE_FAILS, capitalize } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save when a question or a column has a control type that is not in QuestionControlType.All.
// The JSON converter parses each type with QuestionControlType.Parse, and throws when Parse finds no match
// (QuestionControlTypes.cs:685-699). The match ignores case (QuestionControlTypes.cs:628-637).
// The converter runs for every column of every question, not only for a multi-row question.
// A missing type is not reported here. required-fields reports it (TableColumn.cs:46-47, Question.cs:76-77).

function isUnknown(value: string | null | undefined): boolean {
  return typeof value === "string" && parseControlType(value) === null;
}

function message(owner: string, type: string): string {
  return `${capitalize(owner)} has the type "${type}", which SchemeServe does not know. ${SAVE_FAILS}`;
}

export const controlTypeKnown: Check = {
  id: "control-type-known",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:685-699; SchemeServe.QuestionSetsApi/Models/QuestionSets/TableColumn.cs:44-46",
  title: "Each question and column has a type that SchemeServe knows",
  run: ({ set }) => {
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        const path = `questionPages[${pageIndex}].questions[${questionIndex}]`;
        const owner = questionLabel(question, questionIndex, pageLabel(page, pageIndex));
        if (isUnknown(question.controlType)) {
          const target = hasText(question.formName) ? question.formName : `${path}.controlType`;
          findings.push({ target, message: message(owner, question.controlType) });
        }
        (question.columns ?? []).forEach((column, columnIndex) => {
          if (!isUnknown(column.controlType)) return;
          const named = hasText(question.formName) && hasText(column.formName);
          const target = named ? `${question.formName}_${column.formName}` : `${path}.columns[${columnIndex}].controlType`;
          const columnOwner = named ? `the column ${target}` : `column ${columnIndex + 1} of ${owner}`;
          findings.push({ target, message: message(columnOwner, column.controlType ?? "") });
        });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
