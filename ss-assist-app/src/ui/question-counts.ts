import type { QuestionSet } from "../domain/question-set/types";

// "4 questions", "1 question".
export function questionCount(count: number): string {
  return `${count} ${count === 1 ? "question" : "questions"}`;
}

// "3 pages, 5 questions" for the head of the scheme source row.
// Every page counts, also the calculation and underwriting pages, because the tree shows them all.
export function setCounts(set: QuestionSet): string {
  const pages = set.questionPages.length;
  const questions = set.questionPages.reduce((sum, page) => sum + page.questions.length, 0);
  return `${pages} ${pages === 1 ? "page" : "pages"}, ${questionCount(questions)}`;
}
