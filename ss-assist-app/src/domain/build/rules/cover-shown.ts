import type { QuestionSet } from "../../question-set/types";
import { shownWhen, type ShownWhen } from "./shown-when";

// When a client who takes a cover sees a question. The required setting of a sum insured (cover-condition.ts) and the referral for an empty one
// (ratings/empty-number.ts) need the same answer.

// The answer that takes a cover. answer is the stored one, so a tick is "checked".
export type CoverChoice = { question: string; answer: string };
type Test = ShownWhen["anyOf"][number][number];

// The question, its table, and its page. A condition of one of them hides the question.
export function holdersOf(set: QuestionSet, name: string): string[] {
  return set.questionPages.flatMap(({ questionPageId, questions }) =>
    questions.flatMap(({ formName, columns }) => {
      if (formName === name) return [name, questionPageId ?? ""];
      return columns.some((column) => `${formName ?? ""}_${column.formName ?? ""}` === name) ? [name, formName ?? "", questionPageId ?? ""] : [];
    }),
  );
}

export function conditionsOf(set: QuestionSet, name: string): ShownWhen[] {
  const holders = holdersOf(set, name);
  return shownWhen(set).filter((one) => holders.includes(one.name));
}

// shownWhen says "ticked" for a tick box.
export const testsCover = ({ question, test, answer }: Test, cover: CoverChoice): boolean =>
  question === cover.question && test === "is" && answer.toLowerCase() === (cover.answer === "checked" ? "ticked" : cover.answer).toLowerCase();

// True only when the client sees the question in each case with the cover: nothing hides it, and each condition of the question, its table, and
// its page has a way with no other test than the one for the cover. A table or a page that also holds the question of the cover does not count:
// a client who can take the cover there sees the question too.
export const showsForCover = (set: QuestionSet, name: string, cover: CoverChoice): boolean =>
  conditionsOf(set, name)
    .filter((one) => one.name === name || !holdersOf(set, cover.question).includes(one.name))
    .every(({ action, anyOf }) => action === "show" && anyOf.some((tests) => tests.every((one) => testsCover(one, cover))));
