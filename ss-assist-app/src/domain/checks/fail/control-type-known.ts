import { parseControlType } from "../../question-set/control-types";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save when a question or a column has a control type that is not in QuestionControlType.All.
// The JSON converter parses each type with QuestionControlType.Parse, and throws when Parse finds no match
// (QuestionControlTypes.cs:685-699). The match ignores case (QuestionControlTypes.cs:628-637).
// The converter runs for every column of every question, not only for a multi-row question.
// A missing type is not reported here. required-fields reports it (TableColumn.cs:46-47, Question.cs:76-77).

function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isUnknown(value: string | null | undefined): boolean {
  return typeof value === "string" && parseControlType(value) === null;
}

const MESSAGE = "has a control type that is not in Core's list.";

export const controlTypeKnown: Check = {
  id: "control-type-known",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:685-699; SchemeServe.QuestionSetsApi/Models/QuestionSets/TableColumn.cs:44-46",
  title: "Each control type is known to Core",
  run: ({ set }) => {
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        const path = `questionPages[${pageIndex}].questions[${questionIndex}]`;
        const place = `page ${pageIndex + 1}, question ${questionIndex + 1}`;
        if (isUnknown(question.controlType)) {
          const target = hasText(question.formName) ? question.formName : `${path}.controlType`;
          findings.push({ target, message: `The question at ${place} ${MESSAGE}` });
        }
        question.columns.forEach((column, columnIndex) => {
          if (!isUnknown(column.controlType)) return;
          const target =
            hasText(question.formName) && hasText(column.formName)
              ? `${question.formName}_${column.formName}`
              : `${path}.columns[${columnIndex}].controlType`;
          findings.push({ target, message: `The column at ${place}, column ${columnIndex + 1} ${MESSAGE}` });
        });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
