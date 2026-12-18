import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads, ReadStoppedError } from "../../client/retry";
import { findSchemes } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import { failureReason } from "../text";
import { readRulesById } from "./rule-reread";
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

// Slice 10 Task 7: the target rules that Assist read by id for the rule match (rule-reread.ts), for the scheme of the
// last read. `read` holds each rule that Assist read. `reading` and `failed` hold the ids still open.
export type TargetRuleReads = { schemeId: number; read: ReadonlyMap<number, unknown>; reading: readonly number[]; failed: readonly { id: number; reason: string }[] };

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
  const [ruleReads, setRuleReads] = useState<TargetRuleReads | undefined>(undefined);
  // The same state as ruleReads, for the check of the ids that are read or open already.
  const rulesNow = useRef<TargetRuleReads | undefined>(undefined);
  const lastRules = useRef(0);
  const putRules = useCallback((next: TargetRuleReads | undefined) => {
    rulesNow.current = next;
    setRuleReads(next);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lastFind.current += 1;
      lastRead.current += 1;
      lastRules.current += 1;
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
      lastRules.current += 1;
      putRules(undefined);
      setRead({ status: "reading", schemeId });
      try {
        const result = await readTargetScheme(queue.reads({ isCurrent: current }), schemeId, identity.accountId);
        if (!current()) return;
        setRead(result.ok ? { status: "ready", schemeId, target: result.target } : { status: "failed", schemeId, reason: result.reason, gone: result.gone });
      } catch (error) {
        if (!current() || error instanceof ReadStoppedError || error instanceof StaleSessionError) return;
        console.error("Assist target scheme:", error);
        setRead({ status: "failed", schemeId, reason: TARGET_HOOK_TEXT.unexpected, gone: false });
      }
    },
    [queue, session, putRules],
  );

  // Read by id each rule of the list that Assist has not read and is not reading. A failed id is read only `again`.
  // A new read of the scheme drops the rules and stops the reads.
  const readRules = useCallback(
    async (schemeId: number, ids: readonly number[], again = false) => {
      const now = rulesNow.current?.schemeId === schemeId ? rulesNow.current : { schemeId, read: new Map<number, unknown>(), reading: [], failed: [] };
      const open = ids.filter((id) => !now.read.has(id) && !now.reading.includes(id) && (again || !now.failed.some((item) => item.id === id)));
      if (open.length === 0) return;
      const request = lastRules.current;
      const identity = session.identity;
      const current = () => mounted.current && request === lastRules.current && session.current() === identity;
      putRules({ ...now, reading: [...now.reading, ...open], failed: now.failed.filter((item) => !open.includes(item.id)) });
      try {
        await readRulesById(queue.reads({ isCurrent: current }), schemeId, open, (result) => {
          const state = rulesNow.current;
          if (!current() || !state) return;
          const reading = state.reading.filter((id) => id !== result.id);
          putRules(
            result.ok
              ? { ...state, read: new Map([...state.read, [result.id, result.rule]]), reading }
              : { ...state, reading, failed: [...state.failed, { id: result.id, reason: result.reason }] },
          );
        });
      } catch (error) {
        if (!current() || error instanceof ReadStoppedError || error instanceof StaleSessionError) return;
        console.error("Assist target rules:", error);
        const state = rulesNow.current;
        if (state) putRules({ ...state, reading: state.reading.filter((id) => !open.includes(id)), failed: [...state.failed, ...open.filter((id) => state.reading.includes(id)).map((id) => ({ id, reason: TARGET_HOOK_TEXT.unexpected }))] });
      }
    },
    [queue, session, putRules],
  );

  const clear = useCallback(() => {
    lastFind.current += 1;
    lastRead.current += 1;
    lastRules.current += 1;
    putRules(undefined);
    setSearch({ status: "idle" });
    setRead(undefined);
  }, [putRules]);

  return { search, read, find, readScheme, clear, ruleReads, readRules };
}

export type TargetChooser = ReturnType<typeof useTargetScheme>;
