import type { ListAnswer } from "../../src/jobs/submission/list-run";
import type { KeyedValue } from "./lists";

// The score of one list (slice 13 Task 49).
// - right: the suggestion is an option of the key.
// - wrong: the suggestion is another option, also when no option fits. This is the worst result, because a person can accept it.
// - rightNone: no option fits, and the model said so.
// - missed: an option fits, and the model gave none, or a text that is not in the list.
// - refused: the count of texts that are not in the list. Each one is in missed, noSuggestion, or notComplete also.
// - noSuggestion: no option fits, and code refused the text of the model.
// - notComplete: the model gave no option, or a text that is not in the list, but a part of the list has no answer. So the model did
//   not read the whole list, and the value is not in rightNone, missed, or noSuggestion.
// - failed: the call failed, so the value has no answer.
export type Score = { right: number; wrong: number; rightNone: number; missed: number; refused: number; noSuggestion: number; notComplete: number; failed: number };
export type Fault = { value: string; right: string[]; given: string | null; reason: string };

export const emptyScore = (): Score => ({ right: 0, wrong: 0, rightNone: 0, missed: 0, refused: 0, noSuggestion: 0, notComplete: 0, failed: 0 });

export function scoreList(values: readonly KeyedValue[], answerOf: (index: number) => ListAnswer | undefined): { score: Score; faults: Fault[] } {
  const score = emptyScore();
  const faults: Fault[] = [];
  for (const [index, { value, right }] of values.entries()) {
    const answer = answerOf(index);
    const given = answer?.kind === "suggested" ? answer.option : null;
    const reason = answer?.kind === "suggested" || answer?.kind === "none" ? answer.reason : (answer?.kind ?? "failed");
    if (answer?.kind === "refused") score.refused += 1;
    if (answer === undefined || answer.kind === "failed") score.failed += 1;
    else if (given !== null && right.includes(given)) score.right += 1;
    else if (given !== null) score.wrong += 1;
    else if (answer.missed > 0) score.notComplete += 1;
    else if (right.length > 0) score.missed += 1;
    else if (answer.kind === "none") score.rightNone += 1;
    else score.noSuggestion += 1;
    const isGood = given !== null ? right.includes(given) : answer?.kind === "none" && answer.missed === 0 && right.length === 0;
    if (!isGood) faults.push({ value, right, given, reason });
  }
  return { score, faults };
}

export const scoreText = (score: Score): string =>
  `${score.right} right, ${score.wrong} wrong, ${score.missed} missed, ${score.rightNone} right with no option, ${score.refused} not in the list, ${score.notComplete} not complete, ${score.failed} failed`;

export function totalOf(scores: readonly Score[]): Score {
  const total = emptyScore();
  for (const score of scores) for (const key of Object.keys(total) as (keyof Score)[]) total[key] += score[key];
  return total;
}
