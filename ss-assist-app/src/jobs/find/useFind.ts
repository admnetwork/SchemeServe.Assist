import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { StaleSessionError, type Session } from "../../client/session";
import { kindsOf, type FindKind, type FindPurpose } from "./kinds";
import { FIND_TEXT, findOne, type FindGroup, type FindOutcome } from "./search";

// The search of "Open or find" (slice 19 Task 30). One text starts a search for each kind, and each search has its own state.
// The text, the names, and the results stay in React state only. They never go into browser storage, a log line, the
// conversation, or a usage event. The state stays after a close, so the person can go back to the results.

export type FindState = {
  // The session revision of the state. A state of another session does not show.
  revision: number;
  // A new number for each search, so that the box can take the text of a search that the chat started.
  search: number;
  text: string;
  kinds: readonly FindKind[];
  groups: Readonly<Partial<Record<FindKind, FindGroup>>>;
};

export type FindResults = Readonly<Partial<Record<FindKind, Exclude<FindGroup, { kind: "reading" }>>>>;

export type Find = {
  state: FindState;
  // Start the searches of a text. It gives the results, or undefined when a later search, a clear, or the end of the session dropped
  // them. client is the client of a usage job, for a search of the chat.
  start: (text: string, purpose: FindPurpose, client?: ApiClient) => Promise<FindResults | undefined>;
  // Search one kind again after a failure.
  retry: (kind: FindKind) => void;
};

const emptyState = (revision: number): FindState => ({ revision, search: 0, text: "", kinds: [], groups: {} });

export function useFind({ session, fetch, onSessionEnded }: { session: Session; fetch: FetchLike; onSessionEnded: () => void }): Find {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const revision = session.identity.revision;
  const [state, setState] = useState<FindState>(() => emptyState(revision));
  const stateRef = useRef(state);
  const change = useCallback((next: FindState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const searches = useRef(0);
  const mounted = useRef(false);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      searches.current += 1;
    };
  }, []);

  // Search one kind. It gives undefined when its result is dropped.
  const run = useCallback(
    async (kind: FindKind, text: string, search: number, client: ApiClient): Promise<Exclude<FindGroup, { kind: "reading" }> | undefined> => {
      const identity = session.identity;
      let outcome: FindOutcome;
      try {
        outcome = await findOne(client, kind, text);
      } catch (error) {
        if (error instanceof StaleSessionError) return undefined;
        outcome = { kind: "failed", text: FIND_TEXT.unexpected, canRetry: true };
      }
      if (!mounted.current || search !== searches.current) return undefined;
      if (outcome.kind === "session-ended") {
        // The page of an ended session shows no search. The number of the search changes, so the others tell the page nothing.
        searches.current += 1;
        change(emptyState(session.identity.revision));
        ended.current();
        return undefined;
      }
      if (session.current() !== identity) return undefined;
      const now = stateRef.current;
      change({ ...now, groups: { ...now.groups, [kind]: outcome } });
      return outcome;
    },
    [session, change],
  );

  const start = useCallback<Find["start"]>(
    async (text, purpose, client = api) => {
      const query = text.trim();
      const kinds = kindsOf(query, purpose);
      if (kinds.length === 0) return undefined;
      const search = ++searches.current;
      change({ revision: session.identity.revision, search, text: query, kinds, groups: Object.fromEntries(kinds.map((kind) => [kind, { kind: "reading" }])) });
      const results = await Promise.all(kinds.map(async (kind) => [kind, await run(kind, query, search, client)] as const));
      return results.some(([, result]) => result === undefined) ? undefined : (Object.fromEntries(results) as FindResults);
    },
    [api, session, change, run],
  );

  const retry = useCallback<Find["retry"]>(
    (kind) => {
      const now = stateRef.current;
      const group = now.groups[kind];
      if (now.revision !== session.identity.revision || group?.kind !== "failed" || !group.canRetry) return;
      change({ ...now, groups: { ...now.groups, [kind]: { kind: "reading" } } });
      void run(kind, now.text, now.search, api);
    },
    [api, session, change, run],
  );

  const shown = state.revision === revision ? state : emptyState(revision);
  return useMemo(() => ({ state: shown, start, retry }), [shown, start, retry]);
}
