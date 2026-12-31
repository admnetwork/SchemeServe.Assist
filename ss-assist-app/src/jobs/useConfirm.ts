import { useCallback, useEffect, useRef, useState } from "react";
import type { Operation, Proposal, ReadBackRow, Step, StepResult, StepState } from "../domain/proposal";
import type { RecordResult } from "../domain/change/write-steps";
import { validateProposal } from "../domain/validate-proposal";
import type { Session } from "../client/session";
import { startLine } from "../client/session-log";
import type { ErrorCode } from "../domain/session-log/log";
import type { SignOff } from "./run-result";

// The step runner of Apply. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, "Architecture decisions".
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
  // What the step did to each of its records (slice 15 Task 12). The stored write plan keeps them. The runner ignores
  // them.
  records?: RecordResult[];
};

export type StepRun = () => Promise<StepOutcome>;

// The function of one step, with the operation of the step that it is for. after lists the states of each step that
// it depends on that let it run. The default is "done" only. The attach of slice 5 also runs after "held", because a
// held quote has a record (Nic, 2026-11-27).
export type StepFn = { operation: Operation; run: StepRun; after?: readonly StepState[] };

const AFTER_DONE: readonly StepState[] = ["done"];

// Notes about a run that are not the result of a step. A note shows in plain words. A Debug note shows only with
// Debug on. Neither changes a step result.
export type RunNotes = { notes: string[]; debugNotes: string[] };

// Runs once after the last step of a run, on every path, such as the release of the edit lock. The runner does not
// wait for it to show the step results. It must not throw, and a throw is ignored.
export type RunCleanup = () => Promise<RunNotes>;

export type ConfirmRun = { result: NonNullable<Proposal["result"]>; loadAgain: boolean; notes?: string[]; debugNotes?: string[] };

export type ConfirmProgress = { kind: "running" } | { kind: "finished"; run: ConfirmRun };

// The code of a step in the session log. The message of a step can hold a text of SchemeServe, so it stays out.
const STEP_CODES: Readonly<Record<StepState, ErrorCode | undefined>> = {
  done: undefined,
  failed: "step-failed",
  held: "step-held",
  "not run": "step-not-run",
  "outcome unknown": "step-outcome-unknown",
};

function resultOf(n: number, outcome: StepOutcome): StepResult {
  const result: StepResult = { n, state: outcome.state };
  if (outcome.message !== undefined) result.message = outcome.message;
  if (outcome.check !== undefined) result.check = outcome.check;
  return result;
}

// Run the steps in order. runs[i] is the function of steps[i]. Before any call, the count and the operation of each
// function must match the steps. Else no step runs. A step runs only when it is included and each step that it
// depends on has a state in the after list of its function, "done" by default. A function that throws gives "outcome unknown", because the step may have written before the
// error. With a session, each step adds one line to the session log.
export async function runSteps(steps: readonly Step[], runs: readonly StepFn[], isIncluded: (step: Step) => boolean, session?: Session): Promise<ConfirmRun> {
  const matches = runs.length === steps.length && steps.every((step, index) => runs[index].operation === step.operation);
  if (!matches) {
    const results = steps.map((step) => resultOf(step.n, { state: "not run", message: RUNNER_TEXT.mismatch }));
    return { result: { steps: results, readBack: [], sideEffects: [] }, loadAgain: false };
  }
  const results: StepResult[] = [];
  const readBack: ReadBackRow[] = [];
  let loadAgain = false;
  for (const [index, step] of steps.entries()) {
    const { run, after = AFTER_DONE } = runs[index];
    const notDone = (step.dependsOn ?? []).find((n) => {
      const state = results.find((result) => result.n === n)?.state;
      return state === undefined || !after.includes(state);
    });
    const log = session && startLine(session);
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
    log?.(() => ({ kind: "step", operation: step.operation, code: STEP_CODES[outcome.state] }));
    results.push(resultOf(step.n, outcome));
    if (outcome.readBack) readBack.push(...outcome.readBack);
    if (outcome.loadAgain) loadAgain = true;
  }
  return { result: { steps: results, readBack, sideEffects: [] }, loadAgain };
}

// The runs of this session, keyed by proposal id. The state lives in memory only.
// readOnly is that of the session. A read-only session runs no step. With session, the steps go in its log.
// userName is the name that the page read for the signed-in user. The sign-off of each run has it with the time of Confirm.
export function useConfirm({ readOnly }: { readOnly: boolean }, session?: Session, userName?: string) {
  const [signOffs, setSignOffs] = useState<ReadonlyMap<string, SignOff>>(() => new Map());
  const [runs, setRuns] = useState<ReadonlyMap<string, ConfirmProgress>>(() => new Map());
  // A ref, so a second click before the next render finds the first run.
  const started = useRef(new Set<string>());
  // One run at a time in the workspace. A save of a second proposal could overwrite the save of the first.
  const active = useRef(false);
  // The cleanup of the last run. The next run starts its first step only after it ends, so that the release of an
  // edit lock cannot end the lock of the next run. It never rejects.
  const cleaning = useRef<Promise<void>>(Promise.resolve());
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

  // Call the cleanup, and add its notes to the finished run. A cleanup that throws adds nothing.
  const cleanAfter = useCallback(
    async (id: string, cleanup: RunCleanup, run: ConfirmRun | undefined): Promise<void> => {
      let notes: RunNotes;
      try {
        notes = await cleanup();
      } catch {
        return;
      }
      if (run === undefined || (notes.notes.length === 0 && notes.debugNotes.length === 0)) return;
      record(id, { kind: "finished", run: { ...run, notes: notes.notes, debugNotes: notes.debugNotes } });
    },
    [record],
  );

  // Returns undefined when it does not run: another run is going, the proposal ran before, the session is
  // read-only, or the proposal has an issue. The cleanup runs after the last step on every path, also after an unmount, because the run still ends
  // then. It does not delay the result: its notes join the finished run when it ends.
  const confirm = useCallback(
    async (proposal: Proposal, runs: readonly StepFn[], isIncluded: (step: Step) => boolean, cleanup?: RunCleanup): Promise<ConfirmRun | undefined> => {
      if (active.current || started.current.has(proposal.id)) return undefined;
      // A read-only session never writes. A proposal with any issue never enables Confirm. The runner checks both again.
      if (readOnly || validateProposal(proposal, { readOnly }).length > 0) return undefined;
      active.current = true;
      started.current.add(proposal.id);
      const signOff: SignOff = { at: new Date().toISOString(), ...(userName === undefined ? {} : { by: userName }) };
      if (mounted.current) setSignOffs((current) => new Map(current).set(proposal.id, signOff));
      record(proposal.id, { kind: "running" });
      let run: ConfirmRun | undefined;
      try {
        await cleaning.current;
        run = await runSteps(proposal.change.steps, runs, isIncluded, session);
        record(proposal.id, { kind: "finished", run });
        return run;
      } finally {
        active.current = false;
        if (cleanup) cleaning.current = cleanAfter(proposal.id, cleanup, run);
      }
    },
    [readOnly, record, cleanAfter, session, userName],
  );

  // True while a run is going. The UI blocks Confirm on every proposal then.
  const running = [...runs.values()].some((progress) => progress.kind === "running");

  return { runs, running, confirm, signOffs };
}
