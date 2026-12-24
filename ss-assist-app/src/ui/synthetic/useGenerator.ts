import { useCallback, useEffect, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { StaleSessionError, type Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import { makeSets, readGenerator, requestProblem, type GeneratorData, type MadeSet, type SetRequest } from "../../domain/synthetic/make-sets";
import { chatPorts, newReadStore } from "../chat/chat-ports";
import { failureReason } from "../text";
import { pageWork } from "./page-work";

// The generator of answer sets for the open scheme (slice 13 Task 37). Load reads the question set, the rules, and the
// lookups with GET. Act makes the sets in the browser. Nothing is written, and nothing goes to browser storage. The sets
// stay in React state until another scheme opens or the page closes.

export type GeneratorRun = {
  // The request of these sets.
  request: SetRequest;
  sets: readonly MadeSet[];
  // The number of the set that Assist makes now, or null.
  working: number | null;
  startedAt: number;
  // True when the person stopped the work.
  stopped: boolean;
  failed: string | null;
};

export type GeneratorState =
  | { status: "none" }
  | { status: "reading" }
  | { status: "failed"; text: string }
  | { status: "ready"; data: GeneratorData; run: GeneratorRun | null };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The open scheme, and a number that changes with each open.
  scheme: OpenScheme | undefined;
  openId: number;
};

const UNEXPECTED = "Assist stopped because of an unexpected error.";

export function useGenerator({ session, fetch, onSessionEnded, scheme, openId }: Options) {
  const key = scheme === undefined ? "" : `${openId}|${scheme.schemeId}|${scheme.version}`;
  const [kept, setKept] = useState<{ key: string; state: GeneratorState }>({ key: "", state: { status: "none" } });
  // The work of this number is the only work that can change the state.
  const latest = useRef(0);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;
  const schemeNow = useRef(scheme);
  schemeNow.current = scheme;

  // Another open, another version, and the end of the page stop the work and drop the sets. This is a cleanup, so it runs
  // before the panel of the next scheme starts its read.
  useEffect(
    () => () => {
      latest.current += 1;
      setKept({ key: "", state: { status: "none" } });
    },
    [key],
  );

  const state: GeneratorState = kept.key === key ? kept.state : { status: "none" };

  const read = useCallback(async () => {
    const target = schemeNow.current;
    if (target === undefined) return;
    const own = ++latest.current;
    const isCurrent = () => latest.current === own && session.current() === session.identity;
    const set = (next: GeneratorState) => {
      if (latest.current === own) setKept({ key, state: next });
    };
    set({ status: "reading" });
    try {
      const { reads } = chatPorts({
        client: createApiClient(session, { fetch }),
        session,
        store: newReadStore(),
        state: () => ({ environment: session.identity.environment, openId }),
        views: { openScheme: async () => false },
        isCurrent,
      });
      const result = await readGenerator(target, reads, () => !isCurrent());
      if (latest.current !== own) return;
      if (result.ok) return set({ status: "ready", data: result.data, run: null });
      const { kind, status } = result.failure;
      if (kind === "session-ended" || kind === "signed-out") return ended.current();
      set({ status: "failed", text: failureReason(result.what, kind as ApiFailureKind, status) });
    } catch (error) {
      if (!(error instanceof StaleSessionError)) set({ status: "failed", text: UNEXPECTED });
    }
  }, [session, fetch, key, openId]);

  const data = state.status === "ready" ? state.data : undefined;

  // Gives the reason that Assist cannot use the request, or null.
  const make = useCallback(
    (request: SetRequest): string | null => {
      const target = schemeNow.current;
      if (data === undefined || target === undefined) return null;
      const problem = requestProblem(request, data);
      if (problem !== null) return problem;
      const own = ++latest.current;
      const startedAt = Date.now();
      let run: GeneratorRun = { request, sets: [], working: 1, startedAt, stopped: false, failed: null };
      const show = (change: Partial<GeneratorRun>) => {
        if (latest.current !== own) return;
        run = { ...run, ...change };
        setKept({ key, state: { status: "ready", data, run } });
      };
      show({});
      makeSets(data, target, session.identity.environment, request, { ...pageWork, stopped: () => latest.current !== own }, show)
        .then(({ sets }) => show({ sets, working: null }))
        .catch(() => show({ working: null, failed: UNEXPECTED }));
      return null;
    },
    [data, session, key],
  );

  // Stop the work. The sets that are done stay.
  const stop = useCallback(() => {
    latest.current += 1;
    setKept((old) => (old.state.status === "ready" && old.state.run !== null && old.state.run.working !== null ? { ...old, state: { ...old.state, run: { ...old.state.run, working: null, stopped: true } } } : old));
  }, []);

  return { state, read, make, stop };
}

export type Generator = ReturnType<typeof useGenerator>;
