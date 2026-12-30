// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred } from "../../test/fake-fetch";
import { makeProposal, makeStep } from "../../test/make-proposal";
import type { Proposal, ReadBackRow } from "../domain/proposal";
import { RUNNER_TEXT, runSteps, useConfirm, type RunNotes, type StepFn, type StepOutcome, type StepRun } from "./useConfirm";

// The step runner. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, "Architecture decisions" and Task 9.

afterEach(cleanup);

function twoSteps(overrides: Partial<Proposal> = {}): Proposal {
  return makeProposal({
    change: {
      steps: [
        makeStep({ n: 1, target: "rule 101" }),
        makeStep({ n: 2, target: "rule 102", dependsOn: [1] }),
      ],
    },
    ...overrides,
  });
}

function liveSteps(): Proposal {
  const { change } = twoSteps();
  const destination = { environment: "live", base: "https://api.schemeserve.com", accountId: "1" } as const;
  return twoSteps({ environment: "live", change: { steps: change.steps.map((step) => ({ ...step, destination })) } });
}

function done(message = "Saved"): StepRun {
  return vi.fn(async (): Promise<StepOutcome> => ({ state: "done", message }));
}

const ALL_INCLUDED = () => true;

// The step functions of twoSteps, which has two "update" steps. The second is done when a test gives none.
function fns(first: StepRun, second: StepRun = done()): StepFn[] {
  return [
    { operation: "update", run: first },
    { operation: "update", run: second },
  ];
}

describe("runSteps", () => {
  it("runs the included steps in order and records one result for each step", async () => {
    const order: number[] = [];
    const first: StepRun = async () => {
      order.push(1);
      return { state: "done", message: "First" };
    };
    const second: StepRun = async () => {
      order.push(2);
      return { state: "done", message: "Second" };
    };
    const run = await runSteps(twoSteps().change.steps, fns(first, second), ALL_INCLUDED);
    expect(order).toEqual([1, 2]);
    expect(run.result.steps).toEqual([
      { n: 1, state: "done", message: "First" },
      { n: 2, state: "done", message: "Second" },
    ]);
    expect(run.result.readBack).toEqual([]);
    expect(run.result.sideEffects).toEqual([]);
    expect(run.loadAgain).toBe(false);
  });

  it("gives a step that the person left out the state not run, and does not call it", async () => {
    const second = done();
    const run = await runSteps(twoSteps().change.steps, fns(done(), second), (step) => step.n !== 2);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps[1]).toEqual({ n: 2, state: "not run", message: RUNNER_TEXT.leftOut });
  });

  it("gives a step that depends on a step that is not done the state not run, and does not call it", async () => {
    const second = done();
    const failed: StepRun = async () => ({ state: "failed", message: "Refused" });
    const run = await runSteps(twoSteps().change.steps, fns(failed, second), ALL_INCLUDED);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps).toEqual([
      { n: 1, state: "failed", message: "Refused" },
      { n: 2, state: "not run", message: RUNNER_TEXT.dependsOn(1) },
    ]);
  });

  it("gives a step that throws the state outcome unknown, because the step may have written", async () => {
    const second = done();
    const throws: StepRun = async () => {
      throw new Error("boom");
    };
    const run = await runSteps(twoSteps().change.steps, fns(throws, second), ALL_INCLUDED);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps).toEqual([
      { n: 1, state: "outcome unknown", message: RUNNER_TEXT.unexpected },
      { n: 2, state: "not run", message: RUNNER_TEXT.dependsOn(1) },
    ]);
    expect(run.loadAgain).toBe(true);
  });

  it("runs no step when the count of step functions does not match the steps", async () => {
    const first = done();
    const run = await runSteps(twoSteps().change.steps, [{ operation: "update", run: first }], ALL_INCLUDED);
    expect(first).not.toHaveBeenCalled();
    expect(run.result.steps).toEqual([
      { n: 1, state: "not run", message: RUNNER_TEXT.mismatch },
      { n: 2, state: "not run", message: RUNNER_TEXT.mismatch },
    ]);
  });

  it("runs no step when the operation of a step function does not match its step", async () => {
    const first = done();
    const second = done();
    const runs: StepFn[] = [
      { operation: "update", run: first },
      { operation: "question-set.publish", run: second },
    ];
    const run = await runSteps(twoSteps().change.steps, runs, ALL_INCLUDED);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps.map((step) => step.message)).toEqual([RUNNER_TEXT.mismatch, RUNNER_TEXT.mismatch]);
  });

  it("keeps the read-back rows, the read-back result, and the offer to load again", async () => {
    const rows: ReadBackRow[] = [{ field: "Page1 / ShopName / text", intended: "A", readBack: "B", matches: false }];
    const first: StepRun = async () => ({ state: "failed", message: "Differs", check: "differs", readBack: rows, loadAgain: true });
    const run = await runSteps(twoSteps().change.steps, fns(first, done()), ALL_INCLUDED);
    expect(run.result.steps[0]).toEqual({ n: 1, state: "failed", message: "Differs", check: "differs" });
    expect(run.result.readBack).toEqual(rows);
    expect(run.loadAgain).toBe(true);
  });
});

describe("useConfirm", () => {
  it("runs once for one proposal, also after two calls in the same moment and after it finishes", async () => {
    const held = deferred<StepOutcome>();
    const first = vi.fn(() => held.promise);
    const { result, rerender } = renderHook(() => useConfirm({ readOnly: false }));
    const proposal = twoSteps();

    await act(async () => {
      void result.current.confirm(proposal, fns(first, done()), ALL_INCLUDED);
      void result.current.confirm(proposal, fns(first, done()), ALL_INCLUDED);
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(result.current.runs.get(proposal.id)).toEqual({ kind: "running" });

    rerender();
    await act(async () => {
      held.resolve({ state: "done", message: "Saved" });
    });
    expect(result.current.runs.get(proposal.id)).toMatchObject({ kind: "finished", run: { result: { steps: [{ n: 1, state: "done" }, { n: 2 }] } } });

    await act(async () => {
      await result.current.confirm(proposal, fns(first, done()), ALL_INCLUDED);
    });
    rerender();
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("runs another proposal on its own", async () => {
    const first = done();
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    await act(async () => {
      await result.current.confirm(twoSteps({ id: "p1" }), fns(first), ALL_INCLUDED);
      await result.current.confirm(twoSteps({ id: "p2" }), fns(first), ALL_INCLUDED);
    });
    expect(first).toHaveBeenCalledTimes(2);
  });

  // Slice 13 Task 2.
  it("runs a proposal on live when the session can write", async () => {
    const first = done();
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    await act(async () => {
      expect(await result.current.confirm(liveSteps(), fns(first), ALL_INCLUDED)).toBeDefined();
    });
    expect(first).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["live", () => liveSteps()],
    ["dev", () => twoSteps()],
  ] as const)("runs no step on %s in a read-only session", async (_name, build) => {
    const first = done();
    const { result } = renderHook(() => useConfirm({ readOnly: true }));
    await act(async () => {
      expect(await result.current.confirm(build(), fns(first), ALL_INCLUDED)).toBeUndefined();
    });
    expect(first).not.toHaveBeenCalled();
    expect(result.current.runs.size).toBe(0);
  });

  it("does not start a second proposal while a run is going, and says that a run is going", async () => {
    const held = deferred<StepOutcome>();
    const first = vi.fn(() => held.promise);
    const other = done();
    const { result } = renderHook(() => useConfirm({ readOnly: false }));

    await act(async () => {
      void result.current.confirm(twoSteps({ id: "p1" }), fns(first), ALL_INCLUDED);
    });
    expect(result.current.running).toBe(true);
    await act(async () => {
      expect(await result.current.confirm(twoSteps({ id: "p2" }), fns(other), ALL_INCLUDED)).toBeUndefined();
    });
    expect(other).not.toHaveBeenCalled();
    expect(result.current.runs.has("p2")).toBe(false);

    await act(async () => {
      held.resolve({ state: "done" });
    });
    expect(result.current.running).toBe(false);
    await act(async () => {
      await result.current.confirm(twoSteps({ id: "p2" }), fns(other), ALL_INCLUDED);
    });
    expect(other).toHaveBeenCalledTimes(1);
  });

  it("runs no step of a proposal with an issue", async () => {
    const first = done();
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    const blocked = twoSteps({
      action: { ...makeProposal().action, issues: [{ id: "x", title: "Blocked", reason: "Blocked", blocking: true }] },
    });
    await act(async () => {
      expect(await result.current.confirm(blocked, fns(first), ALL_INCLUDED)).toBeUndefined();
    });
    expect(first).not.toHaveBeenCalled();
    expect(result.current.runs.size).toBe(0);
  });
});

// The cleanup of a run, such as the release of the edit lock. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 21.
describe("useConfirm with a cleanup", () => {
  it("calls the cleanup once after the last step, and does not wait for it to show the result", async () => {
    const order: string[] = [];
    const held = deferred<RunNotes>();
    const cleanup = vi.fn(() => {
      order.push("cleanup");
      return held.promise;
    });
    const first: StepRun = async () => {
      order.push("step 1");
      return { state: "done" };
    };
    const second: StepRun = async () => {
      order.push("step 2");
      return { state: "done" };
    };
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    const proposal = twoSteps();
    await act(async () => {
      await result.current.confirm(proposal, fns(first, second), ALL_INCLUDED, cleanup);
    });
    expect(order).toEqual(["step 1", "step 2", "cleanup"]);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(result.current.runs.get(proposal.id)).toMatchObject({ kind: "finished" });
    expect(result.current.running).toBe(false);
    await act(async () => {
      held.resolve({ notes: [], debugNotes: [] });
    });
  });

  it("adds the notes of the cleanup to the finished run, and keeps the step results", async () => {
    const cleanup = vi.fn(async (): Promise<RunNotes> => ({ notes: ["A plain note."], debugNotes: ["A debug note."] }));
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    const proposal = twoSteps();
    await act(async () => {
      await result.current.confirm(proposal, fns(done("First"), done("Second")), ALL_INCLUDED, cleanup);
    });
    expect(result.current.runs.get(proposal.id)).toEqual({
      kind: "finished",
      run: {
        result: {
          steps: [
            { n: 1, state: "done", message: "First" },
            { n: 2, state: "done", message: "Second" },
          ],
          readBack: [],
          sideEffects: [],
        },
        loadAgain: false,
        notes: ["A plain note."],
        debugNotes: ["A debug note."],
      },
    });
  });

  it("calls the cleanup when a step throws, and when a step fails", async () => {
    const cleanup = vi.fn(async (): Promise<RunNotes> => ({ notes: [], debugNotes: [] }));
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    const throws: StepRun = async () => {
      throw new Error("boom");
    };
    const fails: StepRun = async () => ({ state: "failed" });
    await act(async () => {
      await result.current.confirm(twoSteps({ id: "p1" }), fns(throws), ALL_INCLUDED, cleanup);
      await result.current.confirm(twoSteps({ id: "p2" }), fns(fails), ALL_INCLUDED, cleanup);
    });
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it("keeps the step results when the cleanup throws", async () => {
    const cleanup = vi.fn(async (): Promise<RunNotes> => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    const proposal = twoSteps();
    await act(async () => {
      await result.current.confirm(proposal, fns(done("First"), done("Second")), ALL_INCLUDED, cleanup);
    });
    expect(result.current.runs.get(proposal.id)).toMatchObject({
      kind: "finished",
      run: { result: { steps: [{ n: 1, state: "done", message: "First" }, { n: 2, state: "done", message: "Second" }] } },
    });
  });

  it("starts the first step of the next run only after the cleanup of the earlier run ends", async () => {
    const held = deferred<RunNotes>();
    const order: string[] = [];
    const cleanup = vi.fn(() => {
      order.push("cleanup start");
      return held.promise.then((notes) => {
        order.push("cleanup end");
        return notes;
      });
    });
    const next: StepRun = async () => {
      order.push("next step");
      return { state: "done" };
    };
    const { result } = renderHook(() => useConfirm({ readOnly: false }));
    await act(async () => {
      await result.current.confirm(twoSteps({ id: "p1" }), fns(done()), ALL_INCLUDED, cleanup);
    });
    let second: Promise<unknown> = Promise.resolve();
    await act(async () => {
      second = result.current.confirm(twoSteps({ id: "p2" }), fns(next), ALL_INCLUDED);
    });
    expect(order).toEqual(["cleanup start"]);
    await act(async () => {
      held.resolve({ notes: [], debugNotes: [] });
      await second;
    });
    expect(order).toEqual(["cleanup start", "cleanup end", "next step"]);
  });

  it("calls the cleanup after an unmount during the run", async () => {
    const held = deferred<StepOutcome>();
    const first = vi.fn(() => held.promise);
    const cleanup = vi.fn(async (): Promise<RunNotes> => ({ notes: ["Note."], debugNotes: [] }));
    const { result, unmount } = renderHook(() => useConfirm({ readOnly: false }));
    let run: Promise<unknown> = Promise.resolve();
    await act(async () => {
      run = result.current.confirm(twoSteps(), fns(first), ALL_INCLUDED, cleanup);
    });
    unmount();
    held.resolve({ state: "done" });
    await run;
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(1));
  });
});

// Slice 5 Task 15: a step function can name the states of the steps it depends on that let it run. Nic decided on
// 2026-11-27 that the attach runs after a quote that is done or held, because the record exists in both cases.
describe("runSteps with after", () => {
  function outcome(state: StepOutcome["state"]): StepRun {
    return async () => ({ state, message: state });
  }

  function withAfter(first: StepRun, second: StepRun): StepFn[] {
    return [
      { operation: "update", run: first },
      { operation: "update", run: second, after: ["done", "held"] },
    ];
  }

  it.each(["done", "held"] as const)("runs a step with after done and held when the step it depends on is %s", async (state) => {
    const second = done();
    const run = await runSteps(twoSteps().change.steps, withAfter(outcome(state), second), ALL_INCLUDED);
    expect(second).toHaveBeenCalledTimes(1);
    expect(run.result.steps[1]).toEqual({ n: 2, state: "done", message: "Saved" });
  });

  it.each(["failed", "outcome unknown", "not run"] as const)("does not run it when the step it depends on is %s", async (state) => {
    const second = done();
    const run = await runSteps(twoSteps().change.steps, withAfter(outcome(state), second), ALL_INCLUDED);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps[1]).toEqual({ n: 2, state: "not run", message: RUNNER_TEXT.dependsOn(1) });
  });

  it("does not run it when the step it depends on was left out", async () => {
    const second = done();
    const run = await runSteps(twoSteps().change.steps, withAfter(done(), second), (step) => step.n !== 1);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps[1]).toEqual({ n: 2, state: "not run", message: RUNNER_TEXT.dependsOn(1) });
  });

  it("keeps done as the only state for a step without after", async () => {
    const second = done();
    const run = await runSteps(twoSteps().change.steps, fns(outcome("held"), second), ALL_INCLUDED);
    expect(second).not.toHaveBeenCalled();
    expect(run.result.steps[1]).toEqual({ n: 2, state: "not run", message: RUNNER_TEXT.dependsOn(1) });
  });
});
