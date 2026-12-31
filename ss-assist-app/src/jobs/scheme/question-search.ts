import type { QuestionSet } from "../../domain/question-set/types";
import { controlTypeLabel } from "./control-type-labels";
import { plainText } from "../plain-text";

// The question search of the tree. It is a navigation aid only. It never selects the target of a change:
// a proposal names a question by its exact form name, because Core compares names with the ordinal comparer.
// The rule follows the Mono editor (docs/question-set-editor-review.md, "Question search"), and also matches page titles.
// The match is a partial match that ignores case. The search text is trimmed.

// The text of one question or one column, in lower case. Each field is a separate entry, so that a match
// cannot start in one field and end in the next.
type Fields = readonly string[];

type QuestionEntry = { fields: Fields; columns: readonly Fields[] };
type PageEntry = { title: string; questions: readonly QuestionEntry[] };

// The lower-case text of each page, question, and column. Build it once for each loaded set.
export type QuestionSearchIndex = { pages: readonly PageEntry[] };

// "all" shows every column of the question. A set shows only the columns at those indexes.
export type ColumnFilter = "all" | ReadonlySet<number>;

export type PageMatch = {
  // True when the page title matches. The tree then shows the whole page.
  whole: boolean;
  // The matching questions by question index, in page order.
  questions: ReadonlyMap<number, ColumnFilter>;
  // The rows that the tree shows as matches. When the title matches, each question and column of the page counts.
  // Else each matching question counts with each column that it shows, and each matching column counts.
  // A question that shows only for its matching columns does not count.
  count: number;
};

function lower(values: readonly (string | null | undefined)[]): Fields {
  const fields: string[] = [];
  for (const value of values) if (value) fields.push(value.toLowerCase());
  return fields;
}

// Each field that the search reads: the form name, the plain text, the Core control type, and the type label
// that the tree shows. A column also gives its full "<question>_<column>" name.
// The label is the text that the tree shows, so a null type matches "No type". This is intentional.
export function buildQuestionSearchIndex(set: QuestionSet): QuestionSearchIndex {
  const pages = set.questionPages.map((page) => ({
    title: (page.pageTitle ?? "").toLowerCase(),
    questions: page.questions.map((question) => ({
      fields: lower([question.formName, plainText(question.text), question.controlType, controlTypeLabel(question.controlType, question.options)]),
      columns: question.columns.map((column) =>
        lower([
          column.formName,
          question.formName !== null && column.formName !== null ? `${question.formName}_${column.formName}` : null,
          plainText(column.text),
          column.controlType,
          controlTypeLabel(column.controlType, column.options),
        ]),
      ),
    })),
  }));
  return { pages };
}

function matches(fields: Fields, term: string): boolean {
  for (const field of fields) if (field.includes(term)) return true;
  return false;
}

// The matching pages by page index. Null when the search text is empty, so the tree shows as before.
// An empty map means that nothing matches.
export function searchQuestionSet(index: QuestionSearchIndex, text: string): ReadonlyMap<number, PageMatch> | null {
  const term = text.trim().toLowerCase();
  if (term === "") return null;
  const result = new Map<number, PageMatch>();
  index.pages.forEach((page, pageIndex) => {
    const whole = page.title.includes(term);
    let count = 0;
    const questions = new Map<number, ColumnFilter>();
    page.questions.forEach((question, questionIndex) => {
      const own = matches(question.fields, term);
      const columns = new Set<number>();
      question.columns.forEach((fields, columnIndex) => {
        if (matches(fields, term)) columns.add(columnIndex);
      });
      if (whole || own) count += 1 + question.columns.length;
      else count += columns.size;
      if (own) questions.set(questionIndex, "all");
      else if (columns.size > 0) questions.set(questionIndex, columns);
    });
    if (whole || questions.size > 0) result.set(pageIndex, { whole, questions, count });
  });
  return result;
}

// The text of the count under the search box. A page whose title matches can have no questions,
// so a count of 0 on a page that shows says so.
export function matchSummary(matchCount: number, pageCount: number): string {
  if (pageCount === 0) return "No question matches";
  return `${matchCount} ${matchCount === 1 ? "match" : "matches"} on ${pageCount} ${pageCount === 1 ? "page" : "pages"}`;
}
