import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { recordSection, startBuild, type SectionOutcome, type SpecBuild } from "../../domain/build/spec-build";
import type { SpecPlan } from "../../domain/build/spec-plan";
import { specResult, type LeftOut, type SpecResult } from "../../domain/build/spec-result";
import type { QuestionSet } from "../../domain/question-set/types";
import { planCall, sectionCall } from "./spec-calls";
import type { SpecReadResult } from "./spec-read";

// The state of a specification build (slice 11 Task 22): the plan call, the Confirm of the plan, and one call for each
// section in plan order. All of it stays in React state. Nothing is stored, and nothing here calls SchemeServe.
//
// A new file, a new or removed reference, and a closed panel abort the call in progress and start with no plan. Each reply
// is used only while its own run is the current one, so a late reply changes nothing.

export type SpecSource = { file: string; read: Extract<SpecReadResult, { ok: true }> };

// The build stops after this count of calls in a row that failed, as E4 does. The cause is then probably not the section,
// and one call can take almost 4 minutes.
export const MAX_FAILED_CALLS = 3;

// The call in progress. n and of count the sections of this run.
export type SpecWork = { step: "plan"; startedAt: number } | { step: "section"; sectionId: string; n: number; of: number; startedAt: number };

type State = {
  source: SpecSource | undefined;
  reference: LoadedReference | undefined;
  plan?: SpecPlan;
  // Why the last plan call gave no usable plan.
  planProblems: string[];
  // Set by the Confirm of the plan.
  build?: SpecBuild;
  leftOut: LeftOut;
  work?: SpecWork;
  // Why the last run stopped before its end.
  stopped?: "person" | "failures";
};

export type SpecBuildState = Omit<State, "source" | "reference"> & {
  base: QuestionSet;
  result: SpecResult | undefined;
  makePlan: () => void;
  confirm: () => void;
  // Builds each section that has no result and no reason of the person.
  goOn: () => void;
  runAgain: (sectionId: string) => void;
  stop: () => void;
  // Gives a reason not to build some sections. No reason sets them back.
  leaveOut: (sectionIds: readonly string[], reason: string | undefined) => void;
};

// onCall tells if the last call failed, for the usage job of the build.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; source: SpecSource | undefined; reference: LoadedReference | undefined };

export function useSpecBuild({ send, onCall, onSessionEnded, source, reference }: Options): SpecBuildState {
  const [held, setState] = useState<State>({ source, reference, planProblems: [], leftOut: {} });
  let state = held;
  if (state.source !== source || state.reference !== reference) {
    state = { source, reference, planProblems: [], leftOut: {} };
    setState(state);
  }
  const base = useMemo(() => reference?.set ?? newSchemeSet(), [reference]);
  const latest = useRef(state);
  latest.current = state;
  const callers = useRef({ send, onCall, onSessionEnded });
  callers.current = { send, onCall, onSessionEnded };
  const run = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    run.current?.abort();
    run.current = null;
  }, []);
  useEffect(() => abort, [source, reference, abort]);

  // Starts a run, or gives undefined while another run is in progress. job gets the signal, and a function that changes the
  // state only while the run is the current one.
  const start = useCallback(
    (job: (signal: AbortSignal, change: (edit: (old: State) => State) => void) => Promise<void>) => {
      if (run.current !== null) return;
      const controller = new AbortController();
      run.current = controller;
      const change = (edit: (old: State) => State) => {
        if (!controller.signal.aborted) setState((old) => (old.source === source && old.reference === reference ? edit(old) : old));
      };
      void job(controller.signal, change).finally(() => {
        if (run.current !== controller) return;
        run.current = null;
        change((old) => ({ ...old, work: undefined }));
      });
    },
    [source, reference],
  );

  const makePlan = useCallback(() => {
    if (source === undefined || latest.current.build !== undefined) return;
    // A run keeps the send of its start, so a late call never gets the job of a new file (slice 14 Task 13).
    const { send, onCall } = callers.current;
    start(async (signal, change) => {
      change((old) => ({ ...old, plan: undefined, planProblems: [], stopped: undefined, work: { step: "plan", startedAt: Date.now() } }));
      const outcome = await planCall(send, signal, source.read.sections, base);
      if (signal.aborted) return;
      onCall?.(!outcome.ok);
      change((old) => (outcome.ok ? { ...old, plan: outcome.plan } : { ...old, planProblems: outcome.texts }));
      if (!outcome.ok && outcome.ended) callers.current.onSessionEnded();
    });
  }, [start, source, base]);

  const buildSections = useCallback(
    (from: SpecBuild, sectionIds: readonly string[]) => {
      if (source === undefined || sectionIds.length === 0) return;
      const { send, onCall } = callers.current;
      start(async (signal, change) => {
        let build = from;
        let failedCalls = 0;
        for (const [index, sectionId] of sectionIds.entries()) {
          change((old) => ({ ...old, build, stopped: undefined, work: { step: "section", sectionId, n: index + 1, of: sectionIds.length, startedAt: Date.now() } }));
          const section = source.read.sections.find(({ id }) => id === sectionId);
          // checkPlanCoverage accepted the plan, so each id is a section.
          if (section === undefined) continue;
          const { outcome, ended } = await sectionCall(send, signal, section, build);
          if (signal.aborted) return;
          onCall?.("failure" in outcome);
          build = record(build, sectionId, outcome);
          const next = build;
          change((old) => ({ ...old, build: next }));
          if (ended) return callers.current.onSessionEnded();
          failedCalls = "failure" in outcome && outcome.failure.kind === "call-failed" ? failedCalls + 1 : 0;
          if (failedCalls >= MAX_FAILED_CALLS && index + 1 < sectionIds.length) return change((old) => ({ ...old, stopped: "failures" }));
        }
      });
    },
    [start, source],
  );

  const confirm = useCallback(() => {
    const { plan, build } = latest.current;
    if (plan === undefined || build !== undefined) return;
    buildSections(startBuild(base, plan.pages), plan.pages.flatMap((page) => page.sectionIds));
  }, [buildSections, base]);

  const goOn = useCallback(() => {
    const { build, leftOut } = latest.current;
    if (build !== undefined) buildSections(build, build.pages.flatMap((page) => page.sections).filter((section) => section.state === "not-run" && leftOut[section.sectionId] === undefined).map((section) => section.sectionId));
  }, [buildSections]);

  const runAgain = useCallback(
    (sectionId: string) => {
      const { build } = latest.current;
      if (build !== undefined) buildSections(build, [sectionId]);
    },
    [buildSections],
  );

  const stop = useCallback(() => {
    if (run.current === null) return;
    abort();
    setState((old) => ({ ...old, work: undefined, stopped: "person" }));
  }, [abort]);

  const leaveOut = useCallback((sectionIds: readonly string[], reason: string | undefined) => {
    setState((old) => {
      const kept = Object.entries(old.leftOut).filter(([id]) => !sectionIds.includes(id));
      return { ...old, leftOut: Object.fromEntries([...kept, ...(reason === undefined ? [] : sectionIds.map((id) => [id, reason] as const))]) };
    });
  }, []);

  const { plan, build, leftOut } = state;
  const result = useMemo(() => (source === undefined || plan === undefined || build === undefined ? undefined : specResult({ sections: source.read.sections, plan, build, leftOut })), [source, plan, build, leftOut]);
  return { ...state, base, result, makePlan, confirm, goOn, runAgain, stop, leaveOut };
}

// A fault of the apply code fails the section. It must not end the run with no word to the person.
function record(build: SpecBuild, sectionId: string, outcome: SectionOutcome): SpecBuild {
  try {
    return recordSection(build, sectionId, outcome);
  } catch {
    return recordSection(build, sectionId, { failure: { kind: "call-failed", error: "fault", message: "Assist has a fault: it could not apply the reply of the model." } });
  }
}
