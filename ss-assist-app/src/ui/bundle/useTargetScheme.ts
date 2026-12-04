import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads, ReadStoppedError } from "../../client/retry";
import { findSchemes } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import { failureReason } from "../text";
import { readTargetScheme } from "./target-read";

// The choice of an existing target scheme, slice 10 Task 4. The person finds a scheme of the target by name or id, and
// Assist reads it (target-read.ts). Each call is a GET through the read queue (retry.ts). The search and the read stay
// in React state. Nothing goes to the Worker or to browser storage.

export type TargetSearch =
  | { status: "idle" }
  | { status: "finding" }
  | { status: "done"; items: { schemeId: number; name: string }[]; full: boolean }
  | { status: "failed"; message: string };

export type TargetRead =
  | { status: "reading"; schemeId: number }
  | { status: "ready"; schemeId: number; target: TargetScheme }
  | { status: "failed"; schemeId: number; reason: string; gone: boolean };

export const TARGET_HOOK_TEXT = {
  findFailed: "Assist could not read the schemes of the target.",
  unexpected: "Assist stopped because of an unexpected error. Assist read nothing.",
} as const;

export function useTargetScheme({ session, fetch }: { session: Session; fetch: FetchLike }) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const queue = useMemo(() => pacedReads(api), [api]);
  const [search, setSearch] = useState<TargetSearch>({ status: "idle" });
  const [read, setRead] = useState<TargetRead | undefined>(undefined);
  // Only the answer to the last search and the last read shows.
  const lastFind = useRef(0);
  const lastRead = useRef(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lastFind.current += 1;
      lastRead.current += 1;
    };
  }, []);

  const find = useCallback(
    async (text: string) => {
      if (text.trim() === "") return;
      const request = ++lastFind.current;
      const identity = session.identity;
      const current = () => mounted.current && request === lastFind.current && session.current() === identity;
      setSearch({ status: "finding" });
      try {
        const result = await findSchemes(queue.reads({ isCurrent: current }), text);
        if (!current()) return;
        setSearch(
          result.ok
            ? { status: "done", items: result.data.items.map(({ schemeId, name }) => ({ schemeId, name })), full: result.data.full }
            : { status: "failed", message: failureReason(TARGET_HOOK_TEXT.findFailed, result.kind, "status" in result ? result.status : undefined) },
        );
      } catch (error) {
        if (!current() || error instanceof ReadStoppedError || error instanceof StaleSessionError) return;
        console.error("Assist target scheme:", error);
        setSearch({ status: "failed", message: TARGET_HOOK_TEXT.unexpected });
      }
    },
    [queue, session],
  );

  const readScheme = useCallback(
    async (schemeId: number) => {
      const request = ++lastRead.current;
      const identity = session.identity;
      const current = () => mounted.current && request === lastRead.current && session.current() === identity;
      setRead({ status: "reading", schemeId });
      try {
        const result = await readTargetScheme(queue.reads({ isCurrent: current }), schemeId);
        if (!current()) return;
        setRead(result.ok ? { status: "ready", schemeId, target: result.target } : { status: "failed", schemeId, reason: result.reason, gone: result.gone });
      } catch (error) {
        if (!current() || error instanceof ReadStoppedError || error instanceof StaleSessionError) return;
        console.error("Assist target scheme:", error);
        setRead({ status: "failed", schemeId, reason: TARGET_HOOK_TEXT.unexpected, gone: false });
      }
    },
    [queue, session],
  );

  const clear = useCallback(() => {
    lastFind.current += 1;
    lastRead.current += 1;
    setSearch({ status: "idle" });
    setRead(undefined);
  }, []);

  return { search, read, find, readScheme, clear };
}

export type TargetChooser = ReturnType<typeof useTargetScheme>;
