import type { QuestionSet } from "../../question-set/types";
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

const answersOf = (options: readonly { value: string | null }[] | undefined) => (options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));

// Only a MultiPage question gives columns. Its rows are the properties, and only its columns can hold a charge.
export function ratedQuestions(set: QuestionSet): Map<QuestionName, RatedQuestion> {
  const found = new Map<QuestionName, RatedQuestion>();
  for (const { questions } of set.questionPages) {
    for (const question of questions) {
      if (question.formName === null) continue;
      if (question.controlType !== "MultiPage") {
        found.set(question.formName, { name: question.formName, controlType: question.controlType, answers: answersOf(question.options) });
        continue;
      }
      for (const column of question.columns) {
        if (column.formName === null) continue;
        const name = `${question.formName}_${column.formName}`;
        found.set(name, { name, table: question.formName, controlType: column.controlType ?? "", answers: answersOf(column.options) });
      }
    }
  }
  return found;
}
