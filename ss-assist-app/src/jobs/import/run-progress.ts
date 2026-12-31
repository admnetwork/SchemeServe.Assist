import type { StepResult, StepState } from "../../domain/proposal";

// The progress of an import run (slice 19 Task 9, P3). The state, the count, and the percentage come from the results of
// the steps, never from a timer. A step with a failed or an unclear result keeps its own state, and it never counts as done.

export type PlannedStep = { n: number; title: string; count: number; included: boolean };

export type StepCount = { done: number; total: number };

// started: the number of the last step that started, or 0. ended: the result of each step that ended. counts: the last count
// that each step gave.
// ratings: where the ratings of each ratings step went.
export type RunMarks = { started: number; ended: ReadonlyMap<number, StepState>; counts: ReadonlyMap<number, StepCount>; ratings?: ReadonlyMap<number, RatingSplit> };

// The ratings of one step: the count that SchemeServe has from a post, the count in the files, and the labels of the ratings
// that neither a post nor a file moved.
export type RatingSplit = { posted: number; total: number; files: number; notMoved: readonly string[] };

// "files to upload" and "not all moved" show in place of done. The result of the step stays done.
export type RunStepState = StepState | "running" | "waits" | "left out" | "files to upload" | "not all moved";

// weight: the items of the step, so that a step with 355 rules weighs more than a step with one insurer.
export type RunStep = { n: number; title: string; state: RunStepState; done: number; total: number; weight: number; notMoved?: readonly string[] };

export function runSteps(plan: readonly PlannedStep[], { started, ended, counts, ratings }: RunMarks): RunStep[] {
  return plan.map(({ n, title, count, included }) => {
    // The runner passes over a step when a step that it depends on did not finish. Such a step has no result yet.
    const state: RunStepState = !included ? "left out" : (ended.get(n) ?? (n === started ? "running" : n < started ? "not run" : "waits"));
    const split = ratings?.get(n);
    if (split) {
      const shown = state !== "done" ? state : split.files > 0 ? "files to upload" : split.notMoved.length > 0 ? "not all moved" : state;
      return { n, title, state: shown, done: split.posted, total: split.total, weight: Math.max(1, count), notMoved: split.notMoved };
    }
    const last = counts.get(n) ?? { done: 0, total: count };
    return { n, title, state, done: state === "done" ? last.total : last.done, total: last.total, weight: Math.max(1, count) };
  });
}

// The part of the run that is done, in whole percent. It is 100 only when each included step is done.
export function runPercent(steps: readonly RunStep[]): number {
  const included = steps.filter(({ state }) => state !== "left out");
  const all = included.reduce((sum, { weight }) => sum + weight, 0);
  if (all === 0) return 0;
  if (included.every(({ state }) => state === "done")) return 100;
  const part = included.reduce((sum, { state, done, total, weight }) => sum + (state === "done" ? weight : total > 0 ? weight * Math.min(1, done / total) : 0), 0);
  return Math.min(99, Math.floor((100 * part) / all));
}

// What the result shows for a step: its state, the count of the posted ratings, and the ratings that did not move.
export function resultStep({ n, state }: Pick<StepResult, "n" | "state">, steps: readonly RunStep[] | undefined): { state: RunStepState; count?: string; notMoved: readonly string[] } {
  const step = steps?.find((item) => item.n === n);
  const notMoved = step?.notMoved ?? [];
  return state === "done" && step && (step.state === "files to upload" || step.state === "not all moved") ? { state: step.state, count: `${step.done} of ${step.total}`, notMoved } : { state, notMoved };
}
