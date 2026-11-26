import { useCallback, useEffect, useRef, useState } from "react";
import type { Operation, Proposal, ReadBackRow, Step, StepResult, StepState } from "../domain/proposal";
import { validateProposal } from "../domain/validate-proposal";

// The step runner of Apply. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, "Architecture decisions".
// It runs the included steps of one proposal in order, and records one StepResult for each step. It knows nothing
// about the steps, so the case slices can use it too. Only the person's Confirm calls it, and it runs once for each
// proposal. It never runs a step again: a retry needs a new proposal and a new Confirm.
//
// Known limit: the runs live in the state of the component that calls useConfirm. If that component unmounts while a
// run is going, the run still ends, but its result does not show. LoopWorkspace holds useConfirm above Workspace, so a
// dock switch does not unmount it. A sign-out does.

export const RUNNER_TEXT = {
  leftOut: "You left out this step.",
  dependsOn: (n: number) => `Step ${n} did not finish, so this step did not run.`,
  mismatch: "Assist could not match its steps to the steps of the proposal, so it ran no step.",
  unexpected: "Assist stopped because of an unexpected error. The step may have run.",
} as const;

// What one step gives back. The runner adds the step number.
export type StepOutcome = {
  state: StepState;
  message?: string;
  check?: StepResult["check"];
  // The read-back rows of this step. They join result.readBack.
  readBack?: ReadBackRow[];
  // True when the person must load the scheme again before a new request.
  loadAgain?: boolean;
};

export type StepRun = () => Promise<StepOutcome>;

// The function of one step, with the operation of the step that it is for.
export type StepFn = { operation: Operation; run: StepRun };

export type ConfirmRun = { result: NonNullable<Proposal["result"]>; loadAgain: boolean };

export type ConfirmProgress = { kind: "running" } | { kind: "finished"; run: ConfirmRun };

function resultOf(n: number, outcome: StepOutcome): StepResult {
  const result: StepResult = { n, state: outcome.state };
  if (outcome.message !== undefined) result.message = outcome.message;
  if (outcome.check !== undefined) result.check = outcome.check;
  return result;
}

// Run the steps in order. runs[i] is the function of steps[i]. Before any call, the count and the operation of each
// function must match the steps. Else no step runs. A step runs only when it is included and each step that it
// depends on is "done". A function that throws gives "outcome unknown", because the step may have written before the
// error.
export async function runSteps(steps: readonly Step[], runs: readonly StepFn[], isIncluded: (step: Step) => boolean): Promise<ConfirmRun> {
  const matches = runs.length === steps.length && steps.every((step, index) => runs[index].operation === step.operation);
  if (!matches) {
    const results = steps.map((step) => resultOf(step.n, { state: "not run", message: RUNNER_TEXT.mismatch }));
    return { result: { steps: results, readBack: [], sideEffects: [] }, loadAgain: false };
  }
  const results: StepResult[] = [];
  const readBack: ReadBackRow[] = [];
  let loadAgain = false;
  for (const [index, step] of steps.entries()) {
    const notDone = (step.dependsOn ?? []).find((n) => results.find((result) => result.n === n)?.state !== "done");
    const { run } = runs[index];
    let outcome: StepOutcome;
    if (!isIncluded(step)) outcome = { state: "not run", message: RUNNER_TEXT.leftOut };
    else if (notDone !== undefined) outcome = { state: "not run", message: RUNNER_TEXT.dependsOn(notDone) };
    else {
      try {
        outcome = await run();
      } catch {
        outcome = { state: "outcome unknown", message: RUNNER_TEXT.unexpected, loadAgain: true };
      }
    }
    results.push(resultOf(step.n, outcome));
    if (outcome.readBack) readBack.push(...outcome.readBack);
    if (outcome.loadAgain) loadAgain = true;
  }
  return { result: { steps: results, readBack, sideEffects: [] }, loadAgain };
}

// The runs of this session, keyed by proposal id. The state lives in memory only.
export function useConfirm() {
  const [runs, setRuns] = useState<ReadonlyMap<string, ConfirmProgress>>(() => new Map());
  // A ref, so a second click before the next render finds the first run.
  const started = useRef(new Set<string>());
  // One run at a time in the workspace. A save of a second proposal could overwrite the save of the first.
  const active = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const record = useCallback((id: string, progress: ConfirmProgress) => {
    if (mounted.current) setRuns((current) => new Map(current).set(id, progress));
  }, []);

  // Returns undefined when it does not run: another run is going, the proposal ran before, it is on live, or it has
  // an issue.
  const confirm = useCallback(
    async (proposal: Proposal, runs: readonly StepFn[], isIncluded: (step: Step) => boolean): Promise<ConfirmRun | undefined> => {
      if (active.current || started.current.has(proposal.id)) return undefined;
      // Live is read-only. A proposal with any issue never enables Confirm. The runner checks both again.
      if (proposal.environment === "live" || validateProposal(proposal).length > 0) return undefined;
      active.current = true;
      started.current.add(proposal.id);
      record(proposal.id, { kind: "running" });
      try {
        const run = await runSteps(proposal.change.steps, runs, isIncluded);
        record(proposal.id, { kind: "finished", run });
        return run;
      } finally {
        active.current = false;
      }
    },
    [record],
  );

  // True while a run is going. The UI blocks Confirm on every proposal then.
  const running = [...runs.values()].some((progress) => progress.kind === "running");

  return { runs, running, confirm };
}
