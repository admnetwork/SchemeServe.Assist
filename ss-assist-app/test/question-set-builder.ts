import validRaw from "./fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { Question, QuestionSet, TableColumn } from "../src/domain/question-set/types";

// Builders for synthetic question sets. Each copies a part of the valid fixture and changes only the names and types.

export function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The fixture does not parse.");
  return parsed.set;
}

export function column(formName: string | null, controlType: string | null = "Text"): TableColumn {
  const template = validSet().questionPages[0].questions[2].columns[0];
  return { ...template, formName, controlType };
}

export function question(formName: string | null, controlType = "Text", columns: TableColumn[] = []): Question {
  const template = validSet().questionPages[0].questions[0];
  return { ...template, formName, controlType, columns };
}

// A set with the given pages. Each page keeps the id "Page1", "Page2", and so on.
export function setWithPages(...pages: Question[][]): QuestionSet {
  const base = validSet();
  const template = base.questionPages[0];
  return {
    ...base,
    questionPages: pages.map((questions, index) => ({ ...template, questionPageId: `Page${index + 1}`, questions })),
  };
}
