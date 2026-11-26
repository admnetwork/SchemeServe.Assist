import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { curatedContext, type CuratedContext } from "../domain/change/context";
import { parseOneChange, type OneChange } from "../domain/change/one-change";
import type { Issue } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import { validateProposal } from "../domain/validate-proposal";
import { publishStep, saveStep, type PendingSave } from "./save-step";
import { buildSchemeEditProposal, withLookups, type OpenBase, type SchemeEditReply } from "./scheme-edit-proposal";
import type { StepFn } from "./useConfirm";
import { ACT_ROUTE, loopIssue, type Loop } from "./useLoop";

// The scheme-edit loop. Spec: docs/specs/doing/slice-2-scheme-edit.md, "The loop", Load and Act.
// Load is the open of the Saved set. Act sends the request and the curated context to the Worker, which returns one
// change. The browser parses no before or after value from model text: it applies the change to the base set, runs
// the checks, and diffs. Nothing here writes to browser storage.
// Apply gives the step functions of a proposal to the step runner in useConfirm. Only the person's Confirm runs them.

const TEXT = {
  title: "Working on your request",
  unreachable: "Assist could not reach the Assist server.",
  unreadableReply: "The Assist server sent a reply that Assist cannot read.",
  badReply: "The model gave a reply that Assist cannot read. Send the request again, or say it in other words.",
  modelDown: "The model service did not answer. Send the request again later.",
  busy: "The model service is busy. Wait a minute, then send the request again.",
  tooLargeForModel: "This question set is too large for one model call. Assist did not call the model.",
  tooLarge: "The request is too large for the Assist server. Assist did not call the model.",
  failed: "The Assist server did not return a change.",
  repeatedId: "The proposal has the id of an earlier proposal in this session.",
  unexpected: "Assist stopped because of an unexpected error.",
  otherOpen: "You opened another scheme or version. Send the request again.",
} as const;

type Outcome =
  | { kind: "reply"; reply: SchemeEditReply }
  | { kind: "failed"; reason: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIssue(value: unknown): value is Issue {
  return (
    isObject(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.reason === "string" &&
    typeof value.blocking === "boolean"
  );
}

// The reply body of the scheme-edit task, read strictly. Each change of the list must parse again in the browser.
// The UI shows no text of the reply issues. A reply with no change always gives the UI's own unreadable-change issue.
function readReply(body: unknown): SchemeEditReply | undefined {
  if (!isObject(body)) return undefined;
  const { changes, model, durationMs, issues } = body;
  if (typeof model !== "string" || typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return undefined;
  if (!Array.isArray(issues) || !issues.every(isIssue)) return undefined;
  if (!Array.isArray(changes)) return undefined;
  const parsed: OneChange[] = [];
  for (const item of changes) {
    const result = parseOneChange(item);
    if (!result.ok) return undefined;
    parsed.push(result.change);
  }
  return { changes: parsed, model, durationMs, issues };
}

// The error code of a Worker error body { error, message }. The message is never shown.
async function errorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    return isObject(body) && typeof body.error === "string" ? body.error : undefined;
  } catch {
    return undefined;
  }
}

// The reason in plain words for a status that is not 200. Spec: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 7.
async function failureReason(response: Response): Promise<string> {
  const code = await errorCode(response);
  if (response.status === 502) return code === "bad-reply" ? TEXT.badReply : TEXT.modelDown;
  if (response.status === 429) return TEXT.busy;
  if (response.status === 413) return code === "too_large_for_model" ? TEXT.tooLargeForModel : TEXT.tooLarge;
  return TEXT.failed;
}

// One call to the act route. It carries the request and the curated context, and no token.
async function runAct(send: FetchLike, request: string, context: CuratedContext): Promise<Outcome> {
  let response: Response;
  try {
    response = await send(ACT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ task: "scheme-edit", request, context }),
    });
  } catch {
    return { kind: "failed", reason: TEXT.unreachable };
  }
  if (response.status !== 200) return { kind: "failed", reason: await failureReason(response) };
  let body: unknown;
  try {
    body = JSON.parse(await response.text());
  } catch {
    return { kind: "failed", reason: TEXT.unreadableReply };
  }
  const reply = readReply(body);
  return reply ? { kind: "reply", reply } : { kind: "failed", reason: TEXT.unreadableReply };
}

type SchemeEditOptions = {
  session: Session;
  fetch: FetchLike;
  // The session list of useLoop. The scheme-edit proposals join it.
  loop: Pick<Loop, "begin" | "stop" | "add" | "say" | "setDraft">;
  // The open Saved set. Undefined when no Saved set is open.
  base: OpenBase | undefined;
  // True while the base is still the base of the last open.
  isOpenBase: (base: OpenBase) => boolean;
  // Makes the returned set of a save the open base, while the base is still the one that the save used.
  replaceBase: (used: OpenBase, set: QuestionSet, raw: unknown) => OpenBase | undefined;
  // Retires the base after a save with an unknown outcome. Then no proposal from it can save.
  retireBase: (used: OpenBase) => void;
  isRetired: (base: OpenBase) => boolean;
};

export function useSchemeEdit({ session, fetch, loop, base: openBase, isOpenBase, replaceBase, retireBase, isRetired }: SchemeEditOptions) {
  const [busy, setBusy] = useState(false);
  // The set that each proposal saved, for the tree. In memory only.
  const [savedSets, setSavedSets] = useState<ReadonlyMap<string, QuestionSet>>(() => new Map());
  const running = useRef(false);
  const nextId = useRef(1);
  const mounted = useRef(false);
  // The pending save of each scheme-edit proposal with steps. In memory only.
  const pending = useRef(new Map<string, PendingSave>());
  // Stops the lookup wait of a request when the open base changes.
  const stopWait = useRef<(() => void) | undefined>(undefined);
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const { begin, stop, add, say, setDraft } = loop;

  // The cleanup runs when the open base changes and at unmount. A request that waits for the lookups then stops.
  useEffect(
    () => () => {
      stopWait.current?.();
    },
    [openBase],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (running.current || !openBase || !text.trim()) return;
      running.current = true;
      setBusy(true);
      setDraft("");
      say("you", text);
      begin(TEXT.title, "Act");
      const identity = session.identity;
      const current = () => mounted.current && session.current() === identity;
      // A reply for a set that is no longer open is dropped. A new open, also of the same scheme, gives a new base.
      const drop = () => {
        running.current = false;
        setBusy(false);
        say("assist", TEXT.otherOpen);
      };

      // The open shows before the lookups finish. Wait for them, so that no context goes out without the lookups.
      // A change of the open base stops the wait, so the composer cannot stay busy.
      const changed = new Promise<"changed">((resolve) => {
        stopWait.current = () => resolve("changed");
      });
      const read = await Promise.race([openBase.lookups, changed]);
      stopWait.current = undefined;
      if (!mounted.current) return;
      if (read === "changed") {
        if (!current()) {
          running.current = false;
          return setBusy(false);
        }
        return drop();
      }
      const base = withLookups(openBase, read, identity.environment);
      if (!current()) {
        running.current = false;
        return setBusy(false);
      }
      if (!isOpenBase(openBase)) return drop();

      // The context holds the fields that the spec decision table lists, and the lookup shortlist. No other part of
      // the set goes out.
      const context = curatedContext(base.set, base.lookups ?? [], text);
      let outcome: Outcome;
      try {
        outcome = await runAct(fetch, text, context);
      } catch {
        outcome = { kind: "failed", reason: TEXT.unexpected };
      } finally {
        running.current = false;
      }

      if (!mounted.current) return;
      setBusy(false);
      if (!current()) return;
      if (!isOpenBase(openBase)) return drop();
      if (outcome.kind === "failed") return stop("Act", loopIssue("Act", outcome.reason), base.sources);

      const id = `scheme-edit-${identity.revision}-${nextId.current++}`;
      const { changes, ...rest } = outcome.reply;
      const reply = { ...rest, change: changes[0] ?? null };
      const { proposal, contextNotes, plain, newSet } = buildSchemeEditProposal({ id, identity, request: text, base, context, reply });
      // A proposal outside the contract never shows as a proposal.
      const shape = validateProposal(proposal).find((issue) => issue.id === "validate:shape");
      if (shape) return stop("Act", shape, base.sources);
      const added = add({
        proposal,
        sources: proposal.context.sources,
        questionSet: base.set,
        riskGroupsRead: base.riskGroupsRead,
        scheme: openBase.scheme,
        contextNotes,
        plain,
      });
      if (!added) return stop("Act", loopIssue("Act", TEXT.repeatedId), base.sources);
      if (newSet && proposal.change.steps.length > 0) pending.current.set(id, { base: openBase, newSet });
    },
    [session, fetch, openBase, isOpenBase, begin, stop, add, say, setDraft],
  );

  // True when the proposal has a save that Confirm can run. Live is read-only, and a read-only session never writes.
  const canConfirm = useCallback(
    (id: string) => {
      const { environment, readOnly } = session.identity;
      return pending.current.has(id) && environment !== "live" && !readOnly;
    },
    [session],
  );

  // The step functions of a proposal, in the order of its steps. Only the Confirm handler calls this.
  const stepRuns = useCallback(
    (id: string): StepFn[] | undefined => {
      const save = pending.current.get(id);
      if (!save || !canConfirm(id)) return undefined;
      const onSaved = (set: QuestionSet, raw: unknown) => {
        replaceBase(save.base, set, raw);
        if (mounted.current) setSavedSets((current) => new Map(current).set(id, set));
      };
      return [
        {
          operation: "question-set.save",
          // An unclear save may still land at Core, so it retires the base. A throw is unclear too.
          run: async () => {
            try {
              const outcome = await saveStep({ api, pending: save, isCurrentBase: isOpenBase, onSaved });
              if (outcome.state === "outcome unknown") retireBase(save.base);
              return outcome;
            } catch (error) {
              retireBase(save.base);
              throw error;
            }
          },
        },
        { operation: "question-set.publish", run: publishStep },
      ];
    },
    [api, canConfirm, replaceBase, isOpenBase, retireBase],
  );

  // True when an unclear save retired the base of the proposal.
  const isRetiredProposal = useCallback(
    (id: string) => {
      const save = pending.current.get(id);
      return save !== undefined && isRetired(save.base);
    },
    [isRetired],
  );

  // True while the proposal starts from the open base. After a save or a new open, an older proposal is blocked.
  const isCurrent = useCallback(
    (id: string) => {
      const save = pending.current.get(id);
      return save !== undefined && isOpenBase(save.base);
    },
    [isOpenBase],
  );

  return { busy, send, canConfirm, isCurrent, isRetired: isRetiredProposal, stepRuns, savedSets };
}
