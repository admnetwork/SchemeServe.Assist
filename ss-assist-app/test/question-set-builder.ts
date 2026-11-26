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

// A large synthetic set for the speed tests of the question search: 60 pages of 80 questions.
// Each fourth question is a table with 4 columns. Page p has the title "Synthetic page p".
// Question q of page p has the form name "P<p>Q<q>", and column c has the form name "Col<c>".
export function largeSearchSet(): QuestionSet {
  const base = validSet();
  const template = base.questionPages[0];
  const textQuestion = template.questions[0];
  const table = template.questions[2];
  const columnTemplate = table.columns[0];
  const pages = Array.from({ length: 60 }, (_, p) => ({
    ...template,
    pageTitle: `Synthetic page ${p}`,
    questionPageId: `Page${p}`,
    questions: Array.from({ length: 80 }, (_, q): Question => {
      const name = `P${p}Q${q}`;
      if (q % 4 !== 3) return { ...textQuestion, formName: name, text: `Synthetic question ${p} ${q}` };
      return {
        ...table,
        formName: name,
        text: `Synthetic table ${p} ${q}`,
        columns: Array.from({ length: 4 }, (_, c) => ({ ...columnTemplate, formName: `Col${c}`, text: `Synthetic column ${c}` })),
      };
    }),
  }));
  return { ...base, questionPages: pages };
}
