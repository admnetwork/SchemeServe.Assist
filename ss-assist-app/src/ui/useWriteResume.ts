import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import {
  continueKind,
  forgetWritePlan,
  loadWritePlan,
  saveWritePlan,
  withStepResult,
  writeFinished,
  writePlanStorageKey,
  type StoredStepState,
  type StoredWritePlan,
  type WritePlanStorage,
} from "../domain/change/write-plan-store";
import type { RecordResult } from "../domain/change/write-steps";
import { continueWrite } from "./write-resume";

// The stored write plan of the workspace, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. useSchemeEdit records the state of each step through the recorder, before and after the step runs. This hook
// keeps a copy of each plan in memory and saves it to browser storage. A failed save does not stop the write: the copy in
// memory still shows, with a line that says that Assist cannot continue after a reload.
// The plan clears when each included step is done, or when the person dismisses it. Nothing else clears a plan with a
// step that is not done.

// A plan and whether browser storage holds its last state.
export type WritePlanEntry = { plan: StoredWritePlan; notStored: boolean };

export type WriteRecorder = {
  // Before step 1 runs. A new plan of the scheme replaces the plan before it.
  start: (plan: StoredWritePlan) => void;
  step: (schemeId: number, n: number, state: StoredStepState, records?: readonly RecordResult[]) => void;
  // The hash of the set that step 1 saved, for a continue of Publish.
  savedHash: (schemeId: number, hash: string) => void;
  // True when the scheme has a write that can continue. A new write of the scheme waits until the person continues or
  // dismisses it, so that Assist does not lose the steps that are not done.
  blocks: (schemeId: number) => boolean;
};

type Options = { session: Session; fetch: FetchLike; storage: WritePlanStorage | null; schemeId: number | undefined };

export function useWriteResume({ session, fetch, storage, schemeId }: Options) {
  const { environment } = session.identity;
  const memory = useRef(new Map<string, WritePlanEntry>());
  const [version, setVersion] = useState(0);
  const [continuing, setContinuing] = useState(false);
  const running = useRef(false);
  // The messages of the steps of the last continue, for the scheme of that continue. In memory only, because a message
  // can hold an answer of SchemeServe.
  const [messages, setMessages] = useState<{ schemeId: number; messages: ReadonlyMap<number, string> } | undefined>(undefined);
  const mounted = useRef(false);
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const bump = useCallback(() => {
    if (mounted.current) setVersion((value) => value + 1);
  }, []);

  const entryOf = useCallback(
    (id: number): WritePlanEntry | undefined => {
      const kept = memory.current.get(writePlanStorageKey(environment, id));
      if (kept) return kept;
      const loaded = loadWritePlan(storage, environment, id);
      return loaded ? { plan: loaded, notStored: false } : undefined;
    },
    [environment, storage],
  );

  // Keep the plan in memory and in browser storage. A finished plan clears. A refused save removes the stored value, so
  // that a reload does not show an older state of the write.
  const persist = useCallback(
    (plan: StoredWritePlan) => {
      const key = writePlanStorageKey(plan.environment, plan.schemeId);
      if (writeFinished(plan)) {
        forgetWritePlan(storage, plan.environment, plan.schemeId);
        memory.current.delete(key);
      } else {
        const stored = saveWritePlan(storage, plan);
        if (!stored) forgetWritePlan(storage, plan.environment, plan.schemeId);
        memory.current.set(key, { plan, notStored: !stored });
      }
      bump();
    },
    [storage, bump],
  );

  const recorder = useMemo<WriteRecorder>(
    () => ({
      start: (plan) => persist(plan),
      step: (id, n, state, records) => {
        const entry = memory.current.get(writePlanStorageKey(environment, id));
        if (entry) persist(withStepResult(entry.plan, n, state, records));
      },
      savedHash: (id, hash) => {
        const entry = memory.current.get(writePlanStorageKey(environment, id));
        if (entry) persist({ ...entry.plan, savedHash: hash });
      },
      blocks: (id) => {
        const entry = entryOf(id);
        return entry !== undefined && continueKind(entry.plan) === "continue";
      },
    }),
    [environment, persist, entryOf],
  );

  // The plan of the open scheme. version makes it read again after each change.
  const entry = useMemo(() => (schemeId === undefined ? undefined : entryOf(schemeId)), [schemeId, entryOf, version]);

  // Continue the write of the open scheme. Only the person's click on the continue button calls it. It gives the plan
  // after the continue, or undefined when it did not run.
  const continueRun = useCallback(async (): Promise<StoredWritePlan | undefined> => {
    if (running.current || schemeId === undefined || session.identity.readOnly) return undefined;
    const current = entryOf(schemeId);
    if (!current || continueKind(current.plan) !== "continue") return undefined;
    running.current = true;
    setContinuing(true);
    try {
      const result = await continueWrite({ api, plan: current.plan, onChange: persist });
      if (mounted.current) setMessages({ schemeId, messages: result.messages });
      return result.plan;
    } finally {
      running.current = false;
      if (mounted.current) setContinuing(false);
    }
  }, [api, schemeId, session, entryOf, persist]);

  // Forget the write of the open scheme. Only the person's click on the dismiss button calls it.
  const dismiss = useCallback(() => {
    if (running.current || schemeId === undefined) return;
    forgetWritePlan(storage, environment, schemeId);
    memory.current.delete(writePlanStorageKey(environment, schemeId));
    setMessages(undefined);
    bump();
  }, [schemeId, storage, environment, bump]);

  return {
    entry,
    messages: messages && messages.schemeId === schemeId ? messages.messages : undefined,
    continuing,
    recorder,
    continueRun,
    dismiss,
  };
}
