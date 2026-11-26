import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { curatedContext, type CuratedContext } from "../domain/change/context";
import { parseOneChange, type OneChange } from "../domain/change/one-change";
import type { Issue } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import { validateProposal } from "../domain/validate-proposal";
import { droppedText, ORDER_TEXT, saveDropReason } from "./change-order";
import { publishStep, SAVE_TEXT, saveStep, type PendingSave } from "./save-step";
import { buildSchemeEditProposal, withLookups, type EditBase, type OpenBase, type SchemeEditReply } from "./scheme-edit-proposal";
import type { ConfirmRun, StepFn } from "./useConfirm";
import { ACT_ROUTE, loopIssue, type Loop } from "./useLoop";

// The scheme-edit loop. Spec: docs/specs/doing/slice-2-scheme-edit.md, "The loop", Load and Act.
// Load is the open of the Saved set. Act sends the request and the curated context to the Worker, which returns one
// change. The browser parses no before or after value from model text: it applies the change to the base set, runs
// the checks, and diffs. Nothing here writes to browser storage.
// Apply gives the step functions of a proposal to the step runner in useConfirm. Only the person's Confirm runs them.
//
// Changes in order (docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23). The reply can hold more than one change.
// The first proposal holds change 1. The other changes wait in memory, in order, as a queue that belongs to that
// proposal and its base. After the person confirms the proposal and its save passes the read-back, the returned set is
// the base, and Assist applies the next change to it with no new model call. If the save does not pass, or the base
// changes in another way, the queue is dropped and the conversation says why. Nothing is built from a set that was not
// saved. Each proposal holds one change and needs its own Confirm.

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

// The changes that wait for the save of one proposal. n is the place of the change of that proposal, and of is the
// count of the changes of the request. changes holds the changes after it, in order. base is the open base of the
// proposal. next is the base that its save gave. saving is true after its save step started, so that its own save does
// not count as a change of the base.
type Queue = {
  request: string;
  context: CuratedContext;
  model: string;
  durationMs: number;
  changes: OneChange[];
  n: number;
  of: number;
  base: OpenBase;
  next?: OpenBase;
  saving: boolean;
};

// What one proposal of a scheme edit needs to be built and shown.
type Present = {
  request: string;
  base: EditBase;
  openBase: OpenBase;
  context: CuratedContext;
  model: string;
  durationMs: number;
  issues: SchemeEditReply["issues"];
  change: OneChange | null;
  n: number;
  of: number;
  // The changes after this one, in order.
  rest: OneChange[];
};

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
  // The queue of the later changes of a request, keyed by the id of the proposal whose save they wait for. In memory
  // only. It holds the changes and the bases, never a token.
  const queues = useRef(new Map<string, Queue>());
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

  // Why the base of a queue is no longer the open base.
  const baseReason = useCallback(
    (base: OpenBase): string => {
      if (isRetired(base)) return ORDER_TEXT.retired;
      if (!openBase || openBase.scheme.openId !== base.scheme.openId) return ORDER_TEXT.otherOpen;
      return ORDER_TEXT.otherSave;
    },
    [isRetired, openBase],
  );

  // After each render: drop each queue whose base is no longer the open base, and say why. A new open, a save of
  // another proposal, and a retire each change the base. A queue whose own save started waits for afterRun.
  useEffect(() => {
    for (const [id, queue] of queues.current) {
      if (queue.saving || isOpenBase(queue.base)) continue;
      queues.current.delete(id);
      say("assist", droppedText(baseReason(queue.base), queue.n, queue.of));
    }
  });

  // Build the proposal of one change, validate it, and add it to the session list. Then keep the later changes as the
  // queue of this proposal, or drop them and say why when this proposal cannot save. It never calls the network.
  const present = useCallback(
    (input: Present) => {
      const identity = session.identity;
      const { base, openBase: used, change, n, of, rest } = input;
      const id = `scheme-edit-${identity.revision}-${nextId.current++}`;
      const reply = { change, model: input.model, durationMs: input.durationMs, issues: input.issues };
      const order = of > 1 ? { n, of } : undefined;
      const built = buildSchemeEditProposal({ id, identity, request: input.request, base, context: input.context, reply, order });
      const { proposal, contextNotes, plain, newSet } = built;
      // A proposal outside the contract never shows as a proposal.
      const shape = validateProposal(proposal).find((issue) => issue.id === "validate:shape");
      if (shape) return stop("Act", shape, base.sources);
      const added = add({
        proposal,
        sources: proposal.context.sources,
        questionSet: base.set,
        riskGroupsRead: base.riskGroupsRead,
        scheme: used.scheme,
        contextNotes,
        plain,
      });
      if (!added) return stop("Act", loopIssue("Act", TEXT.repeatedId), base.sources);
      const steps = proposal.change.steps.length;
      if (newSet && steps > 0) pending.current.set(id, { base: used, newSet });
      if (rest.length === 0) return;
      // The later changes wait only for a proposal that the person can confirm.
      const canSave = identity.environment !== "live" && !identity.readOnly;
      const applies = !proposal.action.issues.some((issue) => issue.id.startsWith("apply:") || issue.id === "act:unreadable-change");
      let reason: string | undefined;
      if (!canSave) reason = identity.environment === "live" ? ORDER_TEXT.live : ORDER_TEXT.readOnly;
      else if (!applies) reason = ORDER_TEXT.doesNotApply(n, of);
      else if (steps === 0) reason = ORDER_TEXT.nothingToSave(n, of);
      else if (validateProposal(proposal).length > 0) reason = ORDER_TEXT.blocked(n, of);
      if (reason !== undefined) return say("assist", droppedText(reason, n, of));
      queues.current.set(id, {
        request: input.request,
        context: input.context,
        model: input.model,
        durationMs: input.durationMs,
        changes: rest,
        n,
        of,
        base: used,
        saving: false,
      });
    },
    [session, add, stop, say],
  );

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

      // Proposal 1 holds change 1 on the open base. The other changes wait for its save.
      const { changes, model, durationMs, issues } = outcome.reply;
      present({
        request: text,
        base,
        openBase,
        context,
        model,
        durationMs,
        issues,
        change: changes[0] ?? null,
        n: 1,
        of: changes.length,
        rest: changes.slice(1),
      });
    },
    [session, fetch, openBase, isOpenBase, begin, stop, say, setDraft, present],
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
        const next = replaceBase(save.base, set, raw);
        // The next change of the queue applies to this base only.
        const queue = queues.current.get(id);
        if (queue && next) queue.next = next;
        if (mounted.current) setSavedSets((current) => new Map(current).set(id, set));
      };
      return [
        {
          operation: "question-set.save",
          // An unclear save may still land at Core, so it retires the base. A throw is unclear too.
          run: async () => {
            const queue = queues.current.get(id);
            if (queue) queue.saving = true;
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

  // After the Confirm run of a proposal: show the next change of its queue, or drop the queue and say why. The next
  // change applies only when step 1 is "done", so its read-back matches, and the returned set is still the open base.
  // It makes no model call.
  const afterRun = useCallback(
    async (id: string, run: ConfirmRun) => {
      const queue = queues.current.get(id);
      if (!queue) return;
      queues.current.delete(id);
      const { n, of } = queue;
      const save = run.result.steps.find((result) => result.n === 1);
      if (save?.state !== "done") {
        // A save that did not run because the base changed gives the reason of that change.
        const olderBase = save?.state === "not run" && save.message === SAVE_TEXT.olderBase;
        return say("assist", droppedText(olderBase ? baseReason(queue.base) : saveDropReason(save, n, of), n, of));
      }
      const next = queue.next;
      if (!next) return say("assist", droppedText(isOpenBase(queue.base) ? ORDER_TEXT.unreadable(n, of) : baseReason(queue.base), n, of));
      const identity = session.identity;
      // The lookups of the base are the read of its open. The promise is already settled.
      const read = await next.lookups;
      if (!mounted.current || session.current() !== identity) return;
      if (!isOpenBase(next)) return say("assist", droppedText(baseReason(next), n, of));
      // The panel moves to the next proposal, so the conversation says that the save passed.
      say("assist", ORDER_TEXT.saved(n, of));
      const [change, ...rest] = queue.changes;
      present({
        request: queue.request,
        base: withLookups(next, read, identity.environment),
        openBase: next,
        context: queue.context,
        model: queue.model,
        durationMs: queue.durationMs,
        issues: [],
        change: change ?? null,
        n: n + 1,
        of,
        rest,
      });
    },
    [session, isOpenBase, baseReason, say, present],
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

  return { busy, send, canConfirm, isCurrent, isRetired: isRetiredProposal, stepRuns, afterRun, savedSets };
}
