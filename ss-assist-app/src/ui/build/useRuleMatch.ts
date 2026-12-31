import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { askUnitsAgain, matchInput, matchedUnits, openGroups, recordMatch, runGroupAgain, startMatch, type MatchGroup, type MatchOutcome, type MatchedUnit, type NewQuestion, type RuleMatch } from "../../domain/build/rules/match";
import { CALLS_IN_FLIGHT, runPool } from "../../domain/build/spec-schedule";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { againIfSilent } from "./again-if-silent";
import { rulesCall } from "./rule-calls";

// The calls that match the units of a specification with the questions of the build (slice 18 Task 6, rules/match.ts). The groups run at
// the same time, with the limits of the section calls. A group makes its second call, with the faults, directly after its first one.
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
      const { onCall } = latest.current;
      const change = (edit: (old: State) => State) => {
        if (!signal.aborted) setState((old) => (old.sections === sections ? edit(old) : old));
      };
      const send = againIfSilent(latest.current.send, (isOn) => change((old) => ({ ...old, tryingAgain: old.tryingAgain + (isOn ? 1 : -1) })));
      const startedAt = Date.now();
      const running = new Set<string>();
      const waiting = new Set(groupIds);
      let match = from;
      let hasEnded = false;
      const show = () => {
        const [now, work] = [match, { running: [...running], waiting: [...waiting], startedAt }];
        change((old) => ({ ...old, match: now, work }));
      };
      change((old) => ({ ...old, stopped: undefined, tryingAgain: 0 }));
      show();
      try {
        const { stopped } = await runPool(groupIds, async (groupId) => {
          waiting.delete(groupId);
          running.add(groupId);
          show();
          try {
            for (;;) {
              // The call and its record use the same set, also when the build changes during the call.
              const { set } = latest.current;
              const input = matchInput(match, groupId, set);
              if (input === null) return "next";
              const { outcome, ended } = await rulesCall(send, signal, input);
              if (signal.aborted) return "stop";
              onCall?.("failure" in outcome);
              match = recorded(match, groupId, outcome, set);
              if (ended && !hasEnded) latest.current.onSessionEnded();
              hasEnded ||= ended;
              if (ended) return "stop";
              if ("failure" in outcome) return outcome.failure.kind === "call-failed" ? "failed" : "next";
              show();
            }
          } finally {
            running.delete(groupId);
            show();
          }
        }, { limit: CALLS_IN_FLIGHT });
        if (stopped === "failures" && waiting.size > 0) change((old) => ({ ...old, stopped }));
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

// A fault of the check must not end the run with no word to the person.
function recorded(match: RuleMatch, groupId: string, outcome: MatchOutcome, set: QuestionSet): RuleMatch {
  try {
    return recordMatch(match, groupId, outcome, set);
  } catch {
    return recordMatch(match, groupId, { failure: { kind: "unreadable" } }, set);
  }
}
