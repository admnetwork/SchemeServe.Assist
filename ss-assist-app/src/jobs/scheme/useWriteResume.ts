import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import {
  canLeaveNotes,
  continueKind,
  forgetWritePlan,
  leaveNotes,
  loadWritePlan,
  nothingWritten,
  saveWritePlan,
  withStepResult,
  writeFinished,
  writePlanStorageKey,
  type StoredStepState,
  type StoredWritePlan,
  type WritePlanStorage,
} from "../../domain/change/write-plan-store";
import type { RecordResult } from "../../domain/change/write-steps";
import type { QuestionSet } from "../../domain/question-set/types";
import type { NotesFile } from "../notes/save-note";
import { continueWrite } from "./write-resume";

// The stored write plan of the workspace, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. useSchemeEdit records the state of each step through the recorder, before and after the step runs. This hook
// keeps a copy of each plan in memory and saves it to browser storage. A failed save does not stop the write: the copy in
// memory still shows, with a line that says that Assist cannot continue after a reload. The older stored value stays.
// The plan clears when each included step is done, when the set save ends with no write ("not run" or "failed"), or when
// the person dismisses it. Nothing else clears a plan with a step that is not done.
// A plan belongs to the user who confirmed the write. Only that user, on the same environment, sees it, continues it, or
// waits for it.

// A plan and whether browser storage holds its last state.
export type WritePlanEntry = { plan: StoredWritePlan; notStored: boolean };

export type WriteRecorder = {
  // Before step 1 runs. A new plan of the scheme replaces the plan before it.
  // client is the client of the usage job of the write (slice 14 Task 13). A continue in this page uses it too.
  start: (plan: StoredWritePlan, client?: ApiClient) => void;
  step: (schemeId: number, n: number, state: StoredStepState, records?: readonly RecordResult[]) => void;
  // The hash of the set that step 1 saved, for a continue of Publish.
  savedHash: (schemeId: number, hash: string) => void;
  // True when the scheme has a stored write of this user. A new write of the scheme waits until the person continues or
  // dismisses it, so that Assist does not lose the steps that are not done. A plan whose set save wrote nothing is not
  // kept, so it never blocks.
  blocks: (schemeId: number) => boolean;
};

type Options = {
  session: Session;
  fetch: FetchLike;
  storage: WritePlanStorage | null;
  schemeId: number | undefined;
  // Gets the published set after a Publish continue, as the Publish of slice 2 gives it to the workspace.
  onPublished?: (schemeId: number, set: QuestionSet, raw: unknown) => void;
  // Gets the file with all the notes when the notes step cannot prove its write (slice 13 Task 29).
  onNotesFile?: (schemeId: number, file: NotesFile) => void;
};

export function useWriteResume({ session, fetch, storage, schemeId, onPublished, onNotesFile }: Options) {
  const { environment, userId } = session.identity;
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

  // The client of the write of each stored plan. After a reload there is none, and the calls of a continue have no job id.
  const clients = useRef(new Map<string, ApiClient>());

  const bump = useCallback(() => {
    if (mounted.current) setVersion((value) => value + 1);
  }, []);

  const entryOf = useCallback(
    (id: number): WritePlanEntry | undefined => {
      const kept = memory.current.get(writePlanStorageKey(environment, userId, id));
      if (kept) return kept;
      const loaded = loadWritePlan(storage, environment, userId, id);
      return loaded ? { plan: loaded, notStored: false } : undefined;
    },
    [environment, userId, storage],
  );

  // Keep the plan in memory and in browser storage. A finished plan clears, and so does a plan whose set save wrote
  // nothing. A refused save keeps the older stored value: each step reads its records before it writes, so a continue
  // from an older state is safe.
  const persist = useCallback(
    (plan: StoredWritePlan) => {
      const key = writePlanStorageKey(plan.environment, plan.userId, plan.schemeId);
      if (writeFinished(plan) || nothingWritten(plan)) {
        forgetWritePlan(storage, plan.environment, plan.userId, plan.schemeId);
        memory.current.delete(key);
        clients.current.delete(key);
      } else {
        const stored = saveWritePlan(storage, plan);
        memory.current.set(key, { plan, notStored: !stored });
      }
      bump();
    },
    [storage, bump],
  );

  const recorder = useMemo<WriteRecorder>(
    () => ({
      start: (plan, client) => {
        // The messages are those of the write before it.
        if (mounted.current) setMessages(undefined);
        const key = writePlanStorageKey(plan.environment, plan.userId, plan.schemeId);
        clients.current.delete(key);
        if (client) clients.current.set(key, client);
        persist(plan);
      },
      step: (id, n, state, records) => {
        const entry = memory.current.get(writePlanStorageKey(environment, userId, id));
        if (entry) persist(withStepResult(entry.plan, n, state, records));
      },
      savedHash: (id, hash) => {
        const entry = memory.current.get(writePlanStorageKey(environment, userId, id));
        if (entry) persist({ ...entry.plan, savedHash: hash });
      },
      blocks: (id) => entryOf(id) !== undefined,
    }),
    [environment, userId, persist, entryOf],
  );

  // The plan of the open scheme. version makes it read again after each change.
  const entry = useMemo(() => (schemeId === undefined ? undefined : entryOf(schemeId)), [schemeId, entryOf, version]);

  // Continue the write of the open scheme. Only the person's click on a continue button calls it. leavesNotes: that button leaves the
  // notes as they are, so the notes step does not run. It gives the plan
  // after the continue, or undefined when it did not run.
  const continueRun = useCallback(async (leavesNotes = false): Promise<StoredWritePlan | undefined> => {
    if (running.current || schemeId === undefined || session.identity.readOnly) return undefined;
    const current = entryOf(schemeId);
    const kind = current ? continueKind(current.plan) : undefined;
    if (!current || (kind !== "continue" && kind !== "check-save")) return undefined;
    if (leavesNotes && !canLeaveNotes(current.plan)) return undefined;
    const plan = leavesNotes ? leaveNotes(current.plan) : current.plan;
    // persist forgets a finished plan and its client, so the client comes first.
    const client = clients.current.get(writePlanStorageKey(environment, userId, schemeId)) ?? api;
    if (leavesNotes) persist(plan);
    if (writeFinished(plan)) return plan;
    running.current = true;
    setContinuing(true);
    try {
      const id = schemeId;
      const result = await continueWrite({ api: client, plan, onChange: persist, onPublished: (set, raw) => onPublished?.(id, set, raw), onNotesFile: (file) => onNotesFile?.(id, file) });
      if (mounted.current) setMessages({ schemeId, messages: result.messages });
      return result.plan;
    } finally {
      running.current = false;
      if (mounted.current) setContinuing(false);
    }
  }, [api, environment, userId, schemeId, session, entryOf, persist, onPublished, onNotesFile]);

  // Forget the write of the open scheme. Only the person's click on the dismiss button calls it.
  const dismiss = useCallback(() => {
    if (running.current || schemeId === undefined) return;
    forgetWritePlan(storage, environment, userId, schemeId);
    const key = writePlanStorageKey(environment, userId, schemeId);
    memory.current.delete(key);
    clients.current.delete(key);
    setMessages(undefined);
    bump();
  }, [schemeId, storage, environment, userId, bump]);

  return {
    entry,
    messages: messages && messages.schemeId === schemeId ? messages.messages : undefined,
    continuing,
    recorder,
    continueRun,
    dismiss,
  };
}
