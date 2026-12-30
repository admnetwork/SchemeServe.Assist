import { describe, expect, it } from "vitest";
import type { StepState } from "../../domain/proposal";
import { runPercent, runSteps, type PlannedStep } from "./run-progress";

// Slice 19 Task 9, P3: the state, the count, and the percentage of a run come from the results of the steps.

const step = (n: number, count: number, included = true): PlannedStep => ({ n, title: `Step title ${n}`, count, included });
const PLAN = [step(1, 1), step(2, 9), step(3, 5, false), step(4, 90)];
const ended = (...items: [number, StepState][]) => new Map(items);

describe("The progress of a run", () => {
  it("gives each step its state from the results, and its count from the step", () => {
    const steps = runSteps(PLAN, { started: 2, ended: ended([1, "done"]), counts: new Map([[2, { done: 4, total: 9 }]]) });
    expect(steps.map(({ state }) => state)).toEqual(["done", "running", "left out", "waits"]);
    expect(steps[1]).toMatchObject({ title: "Step title 2", done: 4, total: 9 });
  });

  it("never shows a step with a failed or an unclear result as done, and keeps its count", () => {
    for (const state of ["failed", "outcome unknown", "held", "not run"] as const) {
      const steps = runSteps(PLAN, { started: 4, ended: ended([1, "done"], [2, state]), counts: new Map([[2, { done: 9, total: 9 }], [4, { done: 90, total: 90 }]]) });
      expect(steps[1]).toMatchObject({ state, done: 9 });
      expect(runPercent(steps)).toBeLessThan(100);
    }
  });

  it("shows a step that the runner passed over as not run", () => {
    const steps = runSteps(PLAN, { started: 4, ended: ended([1, "failed"]), counts: new Map() });
    expect(steps[1].state).toBe("not run");
  });

  it("weighs each step by its items, and gives 100 only when each included step is done", () => {
    const at = (started: number, results: Map<number, StepState>, counts: [number, { done: number; total: number }][] = []) => runPercent(runSteps(PLAN, { started, ended: results, counts: new Map(counts) }));
    expect(at(0, ended())).toBe(0);
    expect(at(2, ended([1, "done"]), [[2, { done: 0, total: 9 }]])).toBe(1);
    expect(at(4, ended([1, "done"], [2, "done"]), [[4, { done: 45, total: 90 }]])).toBe(55);
    expect(at(4, ended([1, "done"], [2, "done"]), [[4, { done: 90, total: 90 }]])).toBe(99);
    expect(at(4, ended([1, "done"], [2, "done"], [4, "done"]))).toBe(100);
  });

  it("gives 0 for a run with no included step", () => {
    expect(runPercent(runSteps([step(1, 3, false)], { started: 0, ended: ended(), counts: new Map() }))).toBe(0);
  });
});
