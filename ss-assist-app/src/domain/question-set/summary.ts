import type { QuestionSet } from "./types";

// Counts for the Source row of a question set. It holds counts only, never values.
export type QuestionSetSummary = {
  pages: number;
  questions: number;
  columns: number;
  questionTriggers: number;
  pageTriggers: number;
  validators: number;
  riskGroups: number;
};

export function summarizeQuestionSet(set: QuestionSet): QuestionSetSummary {
  const questions = set.questionPages.flatMap((page) => page.questions);
  return {
    pages: set.questionPages.length,
    questions: questions.length,
    columns: questions.reduce((sum, question) => sum + question.columns.length, 0),
    questionTriggers: set.questionPages.reduce((sum, page) => sum + page.questionTriggers.length, 0),
    pageTriggers: set.pageTriggers.length,
    validators: set.questionPages.reduce((sum, page) => sum + page.validators.length, 0),
    riskGroups: set.riskGroups.length,
  };
}
