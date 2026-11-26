import type { QuestionPage, QuestionSet } from "../domain/question-set/types";

// A page that SchemeServe generates: the calculation page or the underwriting page.
// The admin screen does not show these pages, so the tree shows them only with Debug on.
export function isCorePage(page: QuestionPage): boolean {
  return page.isCalculationPage || page.isUnwritingPage;
}

// "4 questions", "1 question".
export function questionCount(count: number): string {
  return `${count} ${count === 1 ? "question" : "questions"}`;
}

// "11 pages, 233 questions" for the head of the scheme source row. It counts the pages that the tree shows.
// With Debug off, the core pages and their questions do not count, so the count matches the admin screen.
export function setCounts(set: QuestionSet, debug: boolean): string {
  const shown = debug ? set.questionPages : set.questionPages.filter((page) => !isCorePage(page));
  const pages = shown.length;
  const questions = shown.reduce((sum, page) => sum + page.questions.length, 0);
  return `${pages} ${pages === 1 ? "page" : "pages"}, ${questionCount(questions)}`;
}
