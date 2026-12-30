import type { StepState } from "../../domain/proposal";

// The progress of an import run (slice 19 Task 9, P3). The state, the count, and the percentage come from the results of
// the steps, never from a timer. A step with a failed or an unclear result keeps its own state, and it never counts as done.

export type PlannedStep = { n: number; title: string; count: number; included: boolean };

export type StepCount = { done: number; total: number };

// started: the number of the last step that started, or 0. ended: the result of each step that ended. counts: the last count
// that each step gave.
export type RunMarks = { started: number; ended: ReadonlyMap<number, StepState>; counts: ReadonlyMap<number, StepCount> };

export type RunStepState = StepState | "running" | "waits" | "left out";

// weight: the items of the step, so that a step with 355 rules weighs more than a step with one insurer.
export type RunStep = { n: number; title: string; state: RunStepState; done: number; total: number; weight: number };

export function runSteps(plan: readonly PlannedStep[], { started, ended, counts }: RunMarks): RunStep[] {
  return plan.map(({ n, title, count, included }) => {
    // The runner passes over a step when a step that it depends on did not finish. Such a step has no result yet.
    const state: RunStepState = !included ? "left out" : (ended.get(n) ?? (n === started ? "running" : n < started ? "not run" : "waits"));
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
