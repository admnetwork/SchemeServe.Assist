import { useCallback, useRef, useState } from "react";
import { forSubjects, setSource, shareAll, START, type Shares, type SourceName, type SourceState, type Subjects } from "../../domain/chat/sources";

// The sources that the person shares with the chat (slice 13 Task 14). The choices are in page memory only.

export type SourcesState = {
  // The choices at this moment, for what is open at this moment. A tool call can come before the next render.
  now: () => Shares;
  set: (name: SourceName, on: boolean) => void;
  shareAll: (names: readonly SourceName[]) => void;
  // Run an open of a scheme by a tool of the chat. It cannot turn the scheme on.
  byTool: <T>(open: () => Promise<T>) => Promise<T>;
};

// subjects reads what is open now, and not what the last render showed.
export function useSources(subjects: () => Subjects): SourcesState {
  const state = useRef<SourceState>(START);
  const [, render] = useState(0);
  const latest = useRef(subjects);
  latest.current = subjects;

  const tools = useRef(0);

  const now = useCallback((): Shares => {
    state.current = forSubjects(state.current, latest.current(), tools.current > 0);
    return state.current.shares;
  }, []);
  const change = useCallback(
    (next: (before: SourceState) => SourceState) => {
      now();
      state.current = next(state.current);
      render((count) => count + 1);
    },
    [now],
  );
  const set = useCallback((name: SourceName, on: boolean) => change((before) => setSource(before, name, on)), [change]);
  const all = useCallback((names: readonly SourceName[]) => change((before) => shareAll(before, names)), [change]);
  const byTool = useCallback(
    async <T,>(open: () => Promise<T>): Promise<T> => {
      now();
      tools.current += 1;
      try {
        return await open();
      } finally {
        // Take in what the open changed, also when it failed, before a change by hand counts again.
        now();
        tools.current -= 1;
      }
    },
    [now],
  );
  return { now, set, shareAll: all, byTool };
}
