import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { askUnitsAgain, matchedUnits, openGroups, runGroupAgain, startMatch, type MatchGroup, type MatchedUnit, type NewQuestion, type RuleMatch } from "../../domain/build/rules/match";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { runMatch } from "./match-run";

// The calls that match the units of a specification with the questions of the build (slice 18 Task 6, rules/match.ts). match-run.ts makes them.
// All of it stays in React state. Nothing is stored, and nothing here calls SchemeServe.
//
// A new specification and a closed panel abort the calls and start with no result. A new set keeps the results, and code checks them again.

export type RuleMatchWork = { running: readonly string[]; waiting: readonly string[]; startedAt: number };

type State = {
  sections: readonly SpecSection[];
  match?: RuleMatch;
  work?: RuleMatchWork;
  // Why the last run stopped before its end.
  stopped?: "person" | "failures";
  // The calls in progress that Assist makes one more time, because the model gave no sign (again-if-silent.ts).
  tryingAgain: number;
};

export type RuleMatchState = Pick<State, "work" | "stopped" | "tryingAgain"> & {
  // Each unit one time, in the order of the specification. Both lists are empty before start.
  units: MatchedUnit[];
  groups: readonly MatchGroup[];
  // The entries of the replies for a unit that was not in the call.
  unknown: number;
  start: () => void;
  // Calls each group that is not complete.
  goOn: () => void;
  canGoOn: boolean;
  // Calls one group again, for its units with no good result. The good results stay.
  runAgain: (groupId: string) => void;
  // Calls only these units, because the set has new questions for them. It does nothing while a run is in progress.
  askAgain: (asks: readonly NewQuestion[]) => void;
  stop: () => void;
};

// onCall tells if the last call failed, for the usage job of the build.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; sections: readonly SpecSection[]; set: QuestionSet };

export function useRuleMatch({ send, onCall, onSessionEnded, sections, set }: Options): RuleMatchState {
  const [held, setState] = useState<State>({ sections, tryingAgain: 0 });
  let state = held;
  if (state.sections !== sections) {
    state = { sections, tryingAgain: 0 };
    setState(state);
  }
  const latest = useRef({ state, send, onCall, onSessionEnded, set });
  latest.current = { state, send, onCall, onSessionEnded, set };
  const run = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    run.current?.abort();
    run.current = null;
  }, []);
  useEffect(() => abort, [sections, abort]);

  const callGroups = useCallback(
    async (from: RuleMatch, groupIds: readonly string[]) => {
      if (run.current !== null) return;
      const controller = new AbortController();
      run.current = controller;
      const { signal } = controller;
      // A run keeps the send of its start, so a later call never gets the job of a new file.
      const { send, onCall } = latest.current;
      const change = (edit: (old: State) => State) => {
        if (!signal.aborted) setState((old) => (old.sections === sections ? edit(old) : old));
      };
      const startedAt = Date.now();
      change((old) => ({ ...old, stopped: undefined, tryingAgain: 0 }));
      try {
        const { hasStopped } = await runMatch(from, groupIds, {
          send,
          signal,
          setOf: () => latest.current.set,
          onProgress: ({ match, running, waiting }) => change((old) => ({ ...old, match, work: { running, waiting, startedAt } })),
          onCall,
          onSessionEnded: () => latest.current.onSessionEnded(),
          onAgain: (isOn) => change((old) => ({ ...old, tryingAgain: old.tryingAgain + (isOn ? 1 : -1) })),
        });
        if (hasStopped) change((old) => ({ ...old, stopped: "failures" }));
      } finally {
        if (run.current === controller) {
          run.current = null;
          change((old) => ({ ...old, work: undefined }));
        }
      }
    },
    [sections],
  );

  const start = useCallback(() => {
    if (latest.current.state.match !== undefined || run.current !== null) return;
    const match = startMatch(sections);
    void callGroups(match, match.groups.map(({ id }) => id));
  }, [callGroups, sections]);

  const goOn = useCallback(() => {
    const { state, set } = latest.current;
    if (state.match !== undefined) void callGroups(state.match, openGroups(state.match, set));
  }, [callGroups]);

  const runAgain = useCallback(
    (groupId: string) => {
      const { state, set } = latest.current;
      const again = state.match && runGroupAgain(state.match, groupId, set);
      if (again !== undefined && again !== state.match) void callGroups(again, [groupId]);
    },
    [callGroups],
  );

  const askAgain = useCallback(
    (asks: readonly NewQuestion[]) => {
      if (latest.current.state.match === undefined || run.current !== null) return;
      const { match, groupIds } = askUnitsAgain(latest.current.state.match, asks);
      if (groupIds.length > 0) void callGroups(match, groupIds);
    },
    [callGroups],
  );

  const stop = useCallback(() => {
    if (run.current === null) return;
    abort();
    setState((old) => ({ ...old, work: undefined, stopped: "person" }));
  }, [abort]);

  const { match, work, stopped, tryingAgain } = state;
  const units = useMemo(() => (match === undefined ? [] : matchedUnits(match, set)), [match, set]);
  const canGoOn = useMemo(() => match !== undefined && work === undefined && openGroups(match, set).length > 0, [match, work, set]);
  return { units, groups: match?.groups ?? [], unknown: match?.unknown ?? 0, work, stopped, tryingAgain, start, goOn, canGoOn, runAgain, askAgain, stop };
}
