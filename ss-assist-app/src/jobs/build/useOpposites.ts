import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { MatchedUnit } from "../../domain/build/rules/match";
import { CHECKS_OPPOSITES, comparedRules, type Opposite, type OppositeCheck } from "../../domain/build/rules/opposite";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { runOpposites } from "./opposite-run";

// The check of the rules against the whole specification (slice 18, rules/opposite.ts), after the reading of the rules. The person works while
// it runs. It is an extra check and not a gate: a failed call says so, and nothing waits for it.
//
// All of it stays in React state. A rule that already has an answer gets no other call, also after another reading of the same words. A new
// specification and a closed panel abort the call.

// - found: the texts for the review. They stay while a new reading runs.
// - check: undefined before the end of the reading, and while the check is off.
// - missing: the count of the rules that the model did not compare.
// - runAgain: calls the failed and the missing rules again.
export type Opposites = { found: readonly Opposite[]; check: OppositeCheck | undefined; missing: number; runAgain: () => void };

// isReading: a call for the rules runs, or a text waits for one.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; sections: readonly SpecSection[]; units: readonly MatchedUnit[]; set: QuestionSet; isReading: boolean; isOn?: boolean };
// done and missing have the keys of the rules.
type State = { sections: readonly SpecSection[]; found: readonly Opposite[]; done: ReadonlySet<string>; missing: ReadonlySet<string>; hasFailed: boolean };

const start = (sections: readonly SpecSection[]): State => ({ sections, found: [], done: new Set(), missing: new Set(), hasFailed: false });

export function useOpposites({ send, onCall, onSessionEnded, sections, units, set, isReading, isOn = CHECKS_OPPOSITES }: Options): Opposites {
  const [held, setState] = useState<State>(() => start(sections));
  let state = held;
  if (state.sections !== sections) {
    state = start(sections);
    setState(state);
  }
  const { found, done, missing, hasFailed } = state;
  const isReady = isOn && !isReading && units.length > 0 && units.every(({ state: now }) => now !== "waiting");
  const rules = useMemo(() => (isReady ? comparedRules(units, set, sections) : []), [isReady, units, set, sections]);
  const open = useMemo(() => rules.filter(({ key }) => !done.has(key)), [rules, done]);

  const latest = useRef({ send, onCall, onSessionEnded });
  latest.current = { send, onCall, onSessionEnded };
  const run = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      run.current?.abort();
      run.current = null;
    },
    [sections],
  );
  // The state changes at the end of a run, so a rule that came during the run gets its call then.
  useEffect(() => {
    if (open.length === 0 || hasFailed || run.current !== null) return;
    const controller = new AbortController();
    run.current = controller;
    const { send: post, onCall: tell } = latest.current;
    void runOpposites(open, sections, { send: post, signal: controller.signal, onCall: tell, onSessionEnded: () => latest.current.onSessionEnded() }).then((ended) => {
      if (controller.signal.aborted) return;
      run.current = null;
      setState((old) => ({
        ...old,
        found: [...new Map([...old.found, ...ended.found].map((one) => [one.id, one])).values()],
        done: ended.hasFailed ? old.done : new Set([...old.done, ...open.map(({ key }) => key)]),
        missing: ended.hasFailed ? old.missing : new Set([...old.missing, ...ended.missing.map(({ key }) => key)]),
        hasFailed: ended.hasFailed,
      }));
    });
  }, [open, hasFailed, sections]);

  const runAgain = useCallback(() => setState((old) => ({ ...old, done: new Set([...old.done].filter((key) => !old.missing.has(key))), missing: new Set(), hasFailed: false })), []);
  const check = !isReady ? undefined : hasFailed ? "failed" : open.length > 0 ? "running" : "done";
  const notCompared = rules.filter(({ key }) => missing.has(key)).length;
  return useMemo(() => ({ found, check, missing: notCompared, runAgain }), [found, check, notCompared, runAgain]);
}
