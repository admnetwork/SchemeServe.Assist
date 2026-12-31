import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { openReadGroups, readFromStart, runReadAgain, startRead, type RatingRead } from "../../domain/build/ratings/read";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { runRead } from "./rating-run";

// The calls that read the rates of a specification (slice 12 Part B Task 19). rating-run.ts makes them. All of it stays in React state, as
// for the rules (useRuleMatch.ts). Nothing is stored, and nothing here calls SchemeServe.
//
// A new list of the sections and a closed panel abort the calls and start with no result. A new set keeps the results.

type State = {
  sections: readonly SpecSection[];
  read?: RatingRead;
  work?: { startedAt: number };
  // Why the last run stopped before its end.
  stopped?: "person" | "failures";
  // The calls in progress that Assist makes one more time, because the model gave no sign.
  tryingAgain: number;
};

export type RatingReadState = Pick<State, "read" | "work" | "stopped" | "tryingAgain"> & {
  start: () => void;
  // Calls each group that is not complete.
  goOn: () => void;
  canGoOn: boolean;
  runAgain: (groupId: string) => void;
  // Calls each of these groups again from its start.
  readAgain: (groupIds: readonly string[]) => void;
  stop: () => void;
};

// onCall tells if the last call failed, for the usage job of the build. set is the set that the calls get.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; sections: readonly SpecSection[]; set: QuestionSet };

export function useRatingRead({ send, onCall, onSessionEnded, sections, set }: Options): RatingReadState {
  const [held, setState] = useState<State>({ sections, tryingAgain: 0 });
  let state = held;
  if (state.sections !== sections) {
    state = { sections, tryingAgain: 0 };
    setState(state);
  }
  // A specification with no part that can have a rate needs no call, so its read is complete.
  const first = useMemo(() => startRead(sections), [sections]);
  const read = state.read ?? (first.groups.length === 0 ? first : undefined);
  const latest = useRef({ read, send, onCall, onSessionEnded, set });
  latest.current = { read, send, onCall, onSessionEnded, set };
  const run = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    run.current?.abort();
    run.current = null;
  }, []);
  useEffect(() => abort, [sections, abort]);

  const callGroups = useCallback(
    async (from: RatingRead, groupIds: readonly string[]) => {
      if (run.current !== null || groupIds.length === 0) return;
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
        const { hasStopped } = await runRead(from, groupIds, {
          send,
          signal,
          setOf: () => latest.current.set,
          onProgress: ({ read: next }) => change((old) => ({ ...old, read: next, work: { startedAt } })),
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
    if (latest.current.read === undefined) void callGroups(first, first.groups.map(({ id }) => id));
  }, [callGroups, first]);
  const goOn = useCallback(() => {
    const { read, set } = latest.current;
    if (read !== undefined) void callGroups(read, openReadGroups(read, set));
  }, [callGroups]);
  const runAgain = useCallback(
    (groupId: string) => {
      const { read, set } = latest.current;
      const again = read && runReadAgain(read, groupId, set);
      if (again !== undefined && again !== read) void callGroups(again, [groupId]);
    },
    [callGroups],
  );
  const readAgain = useCallback(
    (groupIds: readonly string[]) => {
      const { read } = latest.current;
      if (read !== undefined) void callGroups(readFromStart(read, groupIds), groupIds);
    },
    [callGroups],
  );
  const stop = useCallback(() => {
    if (run.current === null) return;
    abort();
    setState((old) => ({ ...old, work: undefined, stopped: "person" }));
  }, [abort]);

  const { work, stopped, tryingAgain } = state;
  const canGoOn = useMemo(() => read !== undefined && work === undefined && openReadGroups(read, set).length > 0, [read, work, set]);
  return { read, work, stopped, tryingAgain, start, goOn, canGoOn, runAgain, readAgain, stop };
}
