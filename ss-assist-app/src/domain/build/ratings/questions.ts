import { isPlainTick, TICKED } from "../../ingest/tick-box";
import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import { isListType, listAnswers } from "../spec-conditions";
import type { QuestionName } from "./items";

// The questions of a set by the name that a rating uses, for slice 12 Part B.

export type RatedQuestion = {
  name: QuestionName;
  // The table question that holds the column. Undefined: a question of the policy.
  table?: string;
  controlType: string;
  // The stored answers. An option with an empty value is a prompt, not an answer.
  answers: string[];
};

// The smallest step between two answers of a number question. A type that is not here has no number.
const STEPS: Record<string, number> = { Number: 1, Money: 0.01, Percentage: 0.01 };

export function stepOf(question: RatedQuestion): number | undefined {
  return Object.hasOwn(STEPS, question.controlType) ? STEPS[question.controlType] : undefined;
}

// The stored answers of a question. A set that a build made has a YesNo question with no options, because Core gives them at the
// read: Yes and No (QS/BLL/QuestionSetSerializerService.cs:589-603). listAnswers knows that, and the rules of slice 18 use it too.
// The engine compares the text of the answer (F2 in engine-facts.ts), so a condition has "Yes" and never 1. A tick box holds
// "checked" for a tick, and nothing for no tick (tick-box.ts).
export function storedAnswers(field: Question | TableColumn): string[] {
  if (isListType(field.controlType)) return listAnswers(field, []).options;
  const values = (field.options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  return parseControlType(field.controlType) === "CheckBox" && isPlainTick({ controlType: field.controlType, options: values.length === 0 ? { kind: "none" } : { kind: "list", values } }) ? [TICKED] : values;
}

// Only a MultiPage question gives columns. Its rows are the properties, and only its columns can hold a charge.
export function ratedQuestions(set: QuestionSet): Map<QuestionName, RatedQuestion> {
  const found = new Map<QuestionName, RatedQuestion>();
  for (const { questions } of set.questionPages) {
    for (const question of questions) {
      if (question.formName === null) continue;
      if (question.controlType !== "MultiPage") {
        found.set(question.formName, { name: question.formName, controlType: question.controlType, answers: storedAnswers(question) });
        continue;
      }
      for (const column of question.columns) {
        if (column.formName === null) continue;
        const name = `${question.formName}_${column.formName}`;
        found.set(name, { name, table: question.formName, controlType: column.controlType ?? "", answers: storedAnswers(column) });
      }
    }
  }
  return found;
}
