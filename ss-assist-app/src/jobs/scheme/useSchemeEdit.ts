import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { loggedFetch } from "../../client/session-log";
import { curatedContext, previousProposal, readPreviousProposal, type CuratedContext, type PreviousProposal } from "../../domain/change/context";
import { planCoverage } from "../../domain/change/coverage";
import { notSchemeEditAlone, oldSystemId, parseOneChange, type ChangeSystemId, type NotSchemeEditReason, type OneChange } from "../../domain/change/one-change";
import { requestChanges } from "../../domain/change/system-id-group";
import { isListOnly, modelRequest, readSystemIdList } from "../../domain/change/system-id-list";
import type { OutsideReads } from "../../domain/change/system-id-references";
import { changedItem as itemOfChange } from "../../domain/notes/changed-item";
import { newQuestionNames } from "../../domain/notes/items";
import { needsDecision, planNoteMoves, sameNoteMoves, type NoteMoves, type NotesRead } from "../../domain/notes/move";
import type { Issue, Method, Source, StepState } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import type { JobContext } from "../../domain/usage/job-context";
import { validateProposal } from "../../domain/validate-proposal";
import { droppedText, holdDecision, ORDER_NOTE_ID, ORDER_TEXT, orderNote, runDecision, savedDetail, type RunDecision } from "./change-order";
import { markChange, planChanges, type PlannedChanges } from "./planned-changes";
import { createEditLock, publishStep, SAVE_TEXT, saveStep, type PendingSave } from "./save-step";
import { buildSchemeEditProposal, requestCoverage, withLookups, type EditBase, type InsurersRead, type OpenBase, type RequestCoverage, type SchemeEditReply } from "./scheme-edit-proposal";
import { listIssues, OTHER_WORDS_ISSUE, OTHER_WORDS_UNREADABLE_ISSUE } from "./system-id-list-issues";
import { readFlaggedEndorsements, readOutsidePlaces } from "./system-id-outside-read";
import { RUNNER_TEXT, type ConfirmRun, type RunCleanup, type StepFn, type StepRun } from "../useConfirm";
import { changeName } from "./planned-changes";
import { pagesNotNamed, pageTitleOf } from "../../domain/chat/named-page";
import { changeMade } from "../usage/job";
import { useJobs } from "../usage/useJobs";
import type { WriteRecorder } from "./useWriteResume";
import { checkSavedUnchanged, WRITE_RESUME_TEXT } from "./write-resume";
import { parsedSetHash, rawSetHash, storedWritePlan } from "../../domain/change/write-plan-store";
import { publishStepNumber, type WriteOperation, type WriteStep } from "../../domain/change/write-steps";
import { MOVE_NOTES_TEXT, moveNotes } from "../notes/move-notes";
import { loadNotes, type NotesFile } from "../notes/save-note";
import { ruleStep } from "./rule-step";
import { ratingStep } from "./rating-step";
import { textStep } from "./text-step";
import type { SentCheck } from "../../domain/chat/tool";
import { ACT_ROUTE } from "../../domain/act-stream";
import { loopIssue, type FromChat } from "../loop";
import type { SchemeLoop } from "./session-proposal";
import type { ReadAgain } from "./useOpenScheme";

// The operations of the set itself. A plan with another step goes to browser storage (slice 15 Task 12).
const SET_OPERATIONS: ReadonlySet<WriteOperation> = new Set<WriteOperation>(["question-set.save", "question-set.publish"]);

// The scheme-edit loop. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop", Load and Act.
// Load is the open of the Saved set. Act sends the request and the curated context to the Worker, which returns one
// change. The browser parses no before or after value from model text: it applies the change to the base set, runs
// the checks, and diffs. Only the recorder of the write plan writes to browser storage (slice 15 Task 12).
// Apply gives the step functions of a proposal to the step runner in useConfirm. Only the person's Confirm runs them.
//
// Changes in order (docs/specs/done/slice-2-scheme-edit-plan.md, Task 23). The reply can hold more than one change.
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
  // Plan Task 8 of slice 2a: the read of the Saved set again.
  readAgainFailed: "Assist could not read the question set again after the save.",
  showsSaved: "The context shows the set that the save returned.",
  loadAgainFailed: "Assist could not read the question set again from SchemeServe.",
  notSent: "Assist did not send the request. Send it again.",
  sendAgain: "Send the request again.",
} as const;

// The read of the Saved set after the last save of a request, as the context pane lists it. Its id differs from the id of
// the question-set source of the proposal, which is the read that the proposal used.
const READ_AGAIN_SOURCE_ID = "question-set-read-again";
const READ_AGAIN_NAME = "Question set, saved, read after the save";

// The parts of a sentence, with no empty part.
function sentence(...parts: string[]): string {
  return parts.filter((part) => part !== "").join(" ");
}

// status is the status of a reply from the act route that is not 200, when there is one.
type Outcome =
  | { kind: "reply"; reply: SchemeEditReply }
  | { kind: "failed"; reason: string; status?: number }
  | { kind: "refused"; reason: string };

// The key of the subject of a record of the previous proposal: the environment, the session revision, and the scheme
// (slice 2a Task 9). Only a Saved set takes a scheme edit, so the scheme also names the version.
export function previousSubject(identity: { environment: string; revision: number }, schemeId: number): string {
  return `${identity.environment}:${identity.revision}:${schemeId}`;
}

// The value of a promise that is already settled, or undefined while it waits. It does not wait. The insurer read of
// an open starts beside the lookup read, so it has usually finished when the person sends a request.
async function settledNow<T>(promise: Promise<T>): Promise<T | undefined> {
  const waiting = Symbol("waiting");
  const value = await Promise.race([promise, Promise.resolve(waiting)]);
  return value === waiting ? undefined : (value as T);
}

// True when the change sets the insurer of a risk group or adds an insurer to the scheme. Only the proposal of such a
// change waits for the read of the scheme's insurers.
// Known limit: a change that follows at once on the same set, after a change that needs no save, does not wait. If the
// insurer read has not finished then, its proposal says that Assist could not read the insurers.
function needsInsurers(change: OneChange | null | undefined): boolean {
  return change?.op === "risk-group.set-insurer" || change?.op === "scheme.add-insurer";
}

// True when the change adds an insurer to the scheme. Only the proposal of such a change waits for the read of the
// account's insurers (plan Task 25).
function needsAccountInsurers(change: OneChange | null | undefined): boolean {
  return change?.op === "scheme.add-insurer";
}

// The two insurer reads of an open, when the change needs them. Each read that the change does not need is the read
// as it is now, or undefined while it goes on. A change of the open base stops the wait: the result is then "changed".
async function insurerReads(
  open: OpenBase,
  change: OneChange | null | undefined,
  stopped: Promise<"changed">,
): Promise<{ insurers: InsurersRead | undefined; accountInsurers: InsurersRead | undefined } | "changed"> {
  const reads = Promise.all([
    needsInsurers(change) ? open.insurers : settledNow(open.insurers),
    needsAccountInsurers(change) ? open.accountInsurers : settledNow(open.accountInsurers),
  ]);
  const result = await Promise.race([reads, stopped]);
  return result === "changed" ? "changed" : { insurers: result[0], accountInsurers: result[1] };
}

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
  // A request that is not a scheme edit has no change beside it, as parseChanges reads it in the Worker.
  if (!notSchemeEditAlone(parsed)) return undefined;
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

// The reason in plain words for a status that is not 200. Spec: docs/specs/done/slice-2-scheme-edit-plan.md, Task 7.
async function failureReason(response: Response): Promise<string> {
  const code = await errorCode(response);
  if (response.status === 502) return code === "bad-reply" ? TEXT.badReply : TEXT.modelDown;
  if (response.status === 429) return TEXT.busy;
  if (response.status === 413) return code === "too_large_for_model" ? TEXT.tooLargeForModel : TEXT.tooLarge;
  return TEXT.failed;
}

// One call to the act route. It carries the request, the curated context, and the record of the previous proposal on the
// same scheme when one exists (slice 2a Task 9), and no token. For a mixed request, request is the other words, and
// listChanges are the system id changes of the list items (slice 15 Task 5).
// Each key of the act body, with its decision. "checked": the check for hidden values reads it. "scheme": it holds the configuration of
// the scheme only, so the check does not read it. A word of a question can be the same as a client name, and the check then stops
// each request. A key with no decision does not compile here, and a test compares the keys with those of the Worker.
export const BODY_KEYS = { task: "checked", request: "checked", previous: "checked", listChanges: "checked", answered: "checked", context: "scheme" } as const;
type ActBody = Partial<Record<keyof typeof BODY_KEYS, unknown>>;

async function runAct(send: FetchLike, request: string, context: CuratedContext, previous?: PreviousProposal, listChanges?: readonly ChangeSystemId[], { signal, answered, check }: { signal?: AbortSignal; answered?: string; check?: SentCheck } = {}): Promise<Outcome> {
  const body: ActBody = { task: "scheme-edit", request, context, ...(previous === undefined ? {} : { previous }), ...(listChanges === undefined ? {} : { listChanges }), ...(answered === undefined ? {} : { answered }) };
  const reason = check?.(Object.fromEntries(Object.entries(body).filter(([key]) => BODY_KEYS[key as keyof typeof BODY_KEYS] !== "scheme")));
  if (reason !== undefined) return { kind: "refused", reason };
  let response: Response;
  try {
    response = await send(ACT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      ...(signal ? { signal } : {}),
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: "failed", reason: TEXT.unreachable };
  }
  if (response.status !== 200) return { kind: "failed", reason: await failureReason(response), status: response.status };
  let given: unknown;
  try {
    given = JSON.parse(await response.text());
  } catch {
    return { kind: "failed", reason: TEXT.unreadableReply };
  }
  const reply = readReply(given);
  return reply ? { kind: "reply", reply } : { kind: "failed", reason: TEXT.unreadableReply };
}

// The end of a request of the chat (slice 13 Task 16). The tool gives it to the model, and the conversation gets no other line.
// changes has a short name of each change of the request, and n is the place of the open one. stopped: the person stopped the reply, or a new open took the page.
export type SchemeEditEnd =
  | { kind: "proposal"; number: number; n: number; changes: string[]; blocked: boolean; canConfirm: boolean; notNamed: readonly string[]; decidesNotes?: true }
  | { kind: "not-scheme-edit"; reason: NotSchemeEditReason }
  | { kind: "failed"; reason: string }
  | { kind: "refused"; reason: string }
  | { kind: "stopped" };

// A request of the chat. The abort of signal stops it. tell gets its end.
type ChatRequest = { fromChat: FromChat; signal: AbortSignal; check?: SentCheck; began: (token: number) => void; tell: (end: SchemeEditEnd) => void };

// The changes that wait for the save of one proposal.
// - n is the place of the change of that proposal. of is the count of the changes of the request.
// - proposal is the number of that proposal in this session.
// - changes holds the changes after it, in order.
// - base is the open base of the proposal. next is the base that its save gave.
// - saving is true after its save step started, so that its own save does not count as a change of the base.
type Queue = {
  // The usage job of the request. Each change of the request is in it.
  job: JobContext;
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
  // The coverage of the request kind, for each later proposal of the request.
  coverage?: RequestCoverage;
  // The list of planned changes, with change n marked as the current change.
  planned?: PlannedChanges;
  // The saved line of change n, said after its save passes the read-back.
  line: SavedLine;
  // True when code read the changes from the request with no model call (Present.byCode).
  byCode?: boolean;
  // The reads of the places outside the set (Present.outside).
  outside?: OutsideReads;
  fromChat?: FromChat;
};

// The saved line of a change of a request with more than one change (plan Task 7). proposal is the number of its
// proposal in the "This session" strip. detail comes from the plain words of the proposal, never from model text.
// fold is the fold key of the history lines of the request.
type SavedLine = { n: number; of: number; proposal: number; detail: string; fold: string };

// What one proposal of a scheme edit needs to be built and shown.
type Present = {
  job: JobContext;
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
  // False when the change before this one needed no save, so this change uses the same set.
  afterSave: boolean;
  // The coverage of the request kind. Code finds it once for each request, from the set that the request read and
  // every change of the reply. Absent when the request names no kind.
  coverage?: RequestCoverage;
  // The list of all changes of the request (plan Task 6). Code works out the values once for each request, from the set
  // that the request read. Each change before this one carries its state. Absent for a request with one change.
  planned?: PlannedChanges;
  // The fold key of the history lines of the request. The conversation shows the latest saved line of a request and
  // folds the older lines (plan Task 7).
  fold: string;
  // True when code read the changes from the request with no model call: a request with only items of the list reader
  // (slice 15 Task 4). Each proposal of the request then has the method "code".
  byCode?: boolean;
  // The issues of the list reader. Only the first proposal of the request holds them.
  listIssues?: Issue[];
  // The reads of the places outside the set, for a request with a system id change (slice 15 Task 3). Read once for
  // each request. Assist writes no place outside the set, so the reads stay valid for each proposal of the request.
  outside?: OutsideReads;
  // The read of the notes, for a system id change of a session that can write.
  notes?: NotesRead;
  // For a request of the chat. Each proposal of the request shows it.
  fromChat?: FromChat;
  // Gets the number of the proposal, if an issue blocks it, and the place of its change. A change that needs no save gives a later call.
  onShown?: (number: number, blocked: boolean, n: number, decidesNotes: boolean) => void;
};

type SchemeEditOptions = {
  session: Session;
  fetch: FetchLike;
  // The session list of useLoop. The scheme-edit proposals join it.
  loop: SchemeLoop;
  // The open Saved set. Undefined when no Saved set is open.
  base: OpenBase | undefined;
  // The open base now. A callback from an earlier render reads it here, not from the base of that render.
  currentBase: () => OpenBase | undefined;
  // True while the base is still the base of the last open.
  isOpenBase: (base: OpenBase) => boolean;
  // Makes the returned set of a save the open base, while the base is still the one that the save used.
  replaceBase: (used: OpenBase, set: QuestionSet, raw: unknown) => OpenBase | undefined;
  // Retires the base after a save with an unknown outcome. Then no proposal from it can save.
  retireBase: (used: OpenBase) => void;
  isRetired: (base: OpenBase) => boolean;
  // The base with a read of the Saved set from Core. A base that a save made gets a new read (plan Task 8 of slice 2a).
  freshBase: (base: OpenBase, client?: ApiClient) => Promise<ReadAgain>;
  // Task T3b. The reply says that the request is not a scheme edit. Assist makes no proposal. token is the view token
  // of the run, from begin. The handler ends the run view: it opens the drop, or it shows the view from before the run
  // with a fixed reply.
  onNotSchemeEdit: (reason: NotSchemeEditReason, run: { token: number; sources: Source[]; method: Method }) => void;
  // Slice 15 Task 12: keeps the write plan and the state of each step in browser storage (useWriteResume).
  writes?: WriteRecorder;
  // Gets the file with all the notes when the notes step cannot prove its write (slice 13 Task 29).
  onNotesFile?: (schemeId: number, file: NotesFile) => void;
};

export function useSchemeEdit({ session, fetch, loop, base: openBase, currentBase, isOpenBase, replaceBase, retireBase, isRetired, freshBase, onNotSchemeEdit, writes, onNotesFile }: SchemeEditOptions) {
  const [busy, setBusy] = useState(false);
  // The set that each proposal saved, for the tree. In memory only.
  const [savedSets, setSavedSets] = useState<ReadonlyMap<string, QuestionSet>>(() => new Map());
  // The read of the Saved set after the last save of a request, keyed by the id of its proposal, as a source with its
  // time and its counts (plan Task 8 of slice 2a). The context pane lists it as the last read. In memory only.
  const [savedReads, setSavedReads] = useState<ReadonlyMap<string, Source>>(() => new Map());
  const running = useRef(false);
  const nextId = useRef(1);
  const nextRequest = useRef(1);
  const mounted = useRef(false);
  // The pending save of each scheme-edit proposal with steps. In memory only.
  const pending = useRef(new Map<string, PendingSave>());
  // The moves of the notes of each proposal, and the proposals whose notes the person decided to leave as they are (slice 13
  // Task 29). In memory only. The ref has the decision of now for a click before the next render.
  const noteMoves = useRef(new Map<string, NoteMoves>());
  const [leftNotes, setLeftNotes] = useState<ReadonlySet<string>>(() => new Set());
  const leftNow = useRef(leftNotes);
  // The change of each proposal, for "Why this change?" after its save.
  const changes = useRef(new Map<string, OneChange>());
  // Stops the lookup wait of a request when the open base changes.
  const stopWait = useRef<(() => void) | undefined>(undefined);
  // Stops the insurer wait of a later change in order when the open base changes.
  const stopQueueWait = useRef<(() => void) | undefined>(undefined);
  // The queue of the later changes of a request, keyed by the id of the proposal whose save they wait for. In memory
  // only. It holds the changes and the bases, never a token.
  const queues = useRef(new Map<string, Queue>());
  // The saved line of the last change of a request, keyed by the id of its proposal. It has no queue, but it gets a
  // saved line after its save passes the read-back too. In memory only.
  const lastLines = useRef(new Map<string, SavedLine>());
  // The base that the save of each proposal gave, keyed by the id of the proposal. After the last save of a request,
  // Assist reads the Saved set again for it (plan Task 8 of slice 2a). In memory only.
  const savedBases = useRef(new Map<string, OpenBase>());
  // The record of the last proposal, with the key of its subject (previousSubject, slice 2a Task 9). The next request on
  // the same subject sends it. It is the record of the last proposal, not of the last save. A follow-up gives a proposal
  // too, so its record replaces the record before it. In memory only. It holds names only.
  const previous = useRef<{ subject: string; record: PreviousProposal } | undefined>(undefined);
  // The changes of the model that each change of a request comes from, as the model gave them (slice 15 Task 5). The
  // evidence of the proposal of the change quotes them. A change keeps its object through the queue, so the key holds.
  // In memory only. It holds the changes of the reply, never a token.
  const quotes = useRef(new WeakMap<OneChange, readonly OneChange[]>());
  // The usage job of each request in words (slice 14 Task 13). It opens at the send. A request that gives no proposal
  // ends it at once. Else it stays open until no proposal of the request waits for its Confirm. jobOf holds the job of each
  // proposal with a save, so a late call has the id of its own job. writing holds the proposals that the person
  // confirmed, until their run ends.
  const jobs = useJobs("scheme-edit", session, fetch);
  const jobOf = useRef(new Map<string, JobContext>());
  const writing = useRef(new Set<string>());
  const { begin, settle, stop, add, say, setDraft } = loop;
  // The handler of the render now. A request that started in an earlier render reads the open scheme of now.
  const notSchemeEdit = useRef(onNotSchemeEdit);
  notSchemeEdit.current = onNotSchemeEdit;

  // The cleanup runs when the open base changes and at unmount. A request that waits for the lookups then stops.
  useEffect(
    () => () => {
      stopWait.current?.();
      stopQueueWait.current?.();
    },
    [openBase],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Why the base of a queue is no longer the open base. It reads the open base now, because afterRun runs from the
  // render of the Confirm click, and the person can open another version during the save.
  const baseReason = useCallback(
    (base: OpenBase): string => {
      if (isRetired(base)) return ORDER_TEXT.retired;
      const now = currentBase();
      if (!now || now.scheme.openId !== base.scheme.openId) return ORDER_TEXT.otherOpen;
      return ORDER_TEXT.otherSave;
    },
    [isRetired, currentBase],
  );

  // After each render: drop each queue whose base is no longer the open base, and say why. A new open, a save of
  // another proposal, and a retire each change the base. A queue whose own save started waits for afterRun.
  useEffect(() => {
    for (const [id, queue] of queues.current) {
      if (queue.saving || isOpenBase(queue.base)) continue;
      queues.current.delete(id);
      say("assist", droppedText(baseReason(queue.base), queue.n, queue.of));
    }
    // The person cannot confirm a proposal whose base is no longer open, so its job ends.
    for (const [id, job] of jobOf.current) {
      const save = pending.current.get(id);
      if (save && !writing.current.has(id) && !isOpenBase(save.base)) jobs.end(job, "not-confirmed");
    }
  });

  // Build the proposal of one change, validate it, and add it to the session list. Then keep the later changes as the
  // queue of this proposal, or drop them and say why when this proposal cannot save. When this change needs no save,
  // it gives the input of the next proposal. It never calls the network.
  const presentOne = useCallback(
    (input: Present): Present | undefined => {
      const identity = session.identity;
      const { base, openBase: used, change, n, of, rest } = input;
      const id = `scheme-edit-${identity.revision}-${nextId.current++}`;
      const reply = { change, model: input.model, durationMs: input.durationMs, issues: input.issues };
      const modelQuotes = change === null ? undefined : quotes.current.get(change);
      const order = of > 1 ? { n, of, afterSave: input.afterSave } : undefined;
      const built = buildSchemeEditProposal({
        id,
        identity,
        request: input.request,
        base,
        context: input.context,
        reply,
        order,
        ...(input.coverage ? { coverage: input.coverage } : {}),
        ...(input.byCode ? { byCode: true } : {}),
        ...(input.listIssues ? { listIssues: input.listIssues } : {}),
        ...(input.outside ? { outside: input.outside } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(modelQuotes ? { modelQuotes } : {}),
      });
      const { contextNotes, plain, newSet, coverage } = built;
      // The list marks this change as current, with the values of this proposal.
      const planned = input.planned ? markChange(input.planned, n, "current", plain?.change, change ?? undefined) : undefined;
      // A proposal outside the contract never shows as a proposal.
      const shape = validateProposal(built.proposal, identity).find((issue) => issue.id === "validate:shape");
      if (shape) {
        jobs.end(input.job, "failed");
        stop("Act", shape, base.sources);
        return undefined;
      }
      // Decide what occurs to the later changes before the proposal shows, so that its order note says it.
      const steps = built.proposal.change.steps.length;
      const decision = holdDecision({
        readOnly: identity.readOnly,
        applies: !built.proposal.action.issues.some((issue) => issue.id.startsWith("apply:") || issue.id === "act:unreadable-change"),
        steps,
        blocked: validateProposal(built.proposal, identity).length > 0,
        n,
        of,
      });
      const note = order && rest.length > 0 ? orderNote(n, of, input.afterSave, decision.kind) : undefined;
      const proposal = note
        ? { ...built.proposal, action: { ...built.proposal.action, issues: built.proposal.action.issues.map((issue) => (issue.id === ORDER_NOTE_ID ? note : issue)) } }
        : built.proposal;
      const number = add({
        proposal,
        sources: proposal.context.sources,
        questionSet: base.set,
        riskGroupsRead: base.riskGroupsRead,
        scheme: used.scheme,
        contextNotes,
        plain,
        ...(coverage ? { coverage } : {}),
        ...(planned ? { planned } : {}),
        ...(input.fromChat ? { fromChat: input.fromChat } : {}),
      });
      if (number === undefined) {
        jobs.end(input.job, "failed");
        stop("Act", loopIssue("Act", TEXT.repeatedId), base.sources);
        return undefined;
      }
      if (built.noteMoves) noteMoves.current.set(id, built.noteMoves);
      input.onShown?.(number, validateProposal(proposal, identity).length > 0, n, built.noteMoves !== undefined && needsDecision(built.noteMoves));
      // This proposal replaces the proposal of an earlier request. A write that goes keeps its job.
      for (const [other, job] of jobOf.current) if (job !== input.job && !writing.current.has(other)) jobs.end(job, "not-confirmed");
      if (newSet && steps > 0) {
        jobOf.current.set(id, input.job);
        if (change !== null) changes.current.set(id, change);
        pending.current.set(id, {
          base: used,
          newSet,
          ...(built.insurerCheck ? { insurerCheck: built.insurerCheck } : {}),
          ...(built.writePlan ? { writePlan: built.writePlan } : {}),
          // Slice 15 Task 13: the Disabled flag that the plan of a system id change used. Step 1 checks it again.
          ...(built.writePlan && built.writePlan.renames.length > 0 && typeof used.scheme.hidden === "boolean" ? { schemeHidden: used.scheme.hidden } : {}),
        });
      }
      // The plain words come from the diff of the set that the save writes, never from model text.
      const line: SavedLine = {
        n,
        of,
        proposal: number,
        detail: savedDetail({ ...(plain ? { plain: plain.change } : {}), change, ...(newSet ? { set: newSet } : {}) }),
        fold: input.fold,
      };
      if (rest.length === 0) {
        if (of > 1 && decision.kind === "hold") lastLines.current.set(id, line);
        return undefined;
      }
      if (decision.kind === "drop") {
        say("assist", droppedText(decision.reason, n, of));
        return undefined;
      }
      if (decision.kind === "skip") {
        // The change needs no save, so the open base is still the saved set. The next change applies to it now.
        say("assist", ORDER_TEXT.noSave(n, of));
        const [next, ...after] = rest;
        // The issues of the list show on the first proposal only.
        const { listIssues: _shown, ...same } = input;
        return {
          ...same,
          change: next ?? null,
          n: n + 1,
          rest: after,
          afterSave: false,
          ...(planned ? { planned: markChange(planned, n, "no-save") } : {}),
        };
      }
      // The later changes wait for the Confirm of this proposal and a save that passes.
      queues.current.set(id, {
        job: input.job,
        request: input.request,
        context: input.context,
        model: input.model,
        durationMs: input.durationMs,
        changes: rest,
        n,
        of,
        base: used,
        saving: false,
        ...(input.coverage ? { coverage: input.coverage } : {}),
        ...(planned ? { planned } : {}),
        line,
        ...(input.byCode ? { byCode: true } : {}),
        ...(input.outside ? { outside: input.outside } : {}),
        ...(input.fromChat ? { fromChat: input.fromChat } : {}),
      });
      return undefined;
    },
    [session, jobs, add, stop, say],
  );

  // Show the proposal of a change, and of each next change that follows at once because the change before it needs no
  // save.
  const present = useCallback(
    (first: Present) => {
      for (let input: Present | undefined = first; input !== undefined; ) input = presentOne(input);
    },
    [presentOne],
  );

  // End the job of a request, unless a proposal of the request waits for its Confirm.
  const endUnlessWaits = useCallback(
    (job: JobContext, outcome: "failed" | "not-confirmed") => {
      if (![...jobOf.current.values()].includes(job)) jobs.end(job, outcome);
    },
    [jobs],
  );

  const runRequest = useCallback(
    async (text: string, job: JobContext, chat?: ChatRequest) => {
      if (!openBase) return;
      const api = jobs.clientOf(job);
      running.current = true;
      setBusy(true);
      // The chat shows the message itself, and the person can write the next one now.
      if (!chat) {
        setDraft("");
        say("you", text);
      }
      const token = begin(TEXT.title, "Act");
      const identity = session.identity;
      const current = () => mounted.current && session.current() === identity && !chat?.signal.aborted;
      chat?.began(token);
      const stopWith = (stage: "Load" | "Act", reason: string, sources: Source[]) => (chat ? chat.tell({ kind: "failed", reason }) : stop(stage, loopIssue(stage, reason), sources));
      const sayWhy = (reason: string) => (chat ? chat.tell({ kind: "failed", reason }) : say("assist", reason));
      // A reply for a set that is no longer open is dropped. A new open, also of the same scheme, gives a new base.
      const drop = () => {
        running.current = false;
        setBusy(false);
        sayWhy(TEXT.otherOpen);
      };

      // The open shows before the lookups finish. Wait for them, so that no context goes out without the lookups.
      // A change of the open base stops the wait, so the composer cannot stay busy.
      const changed = new Promise<"changed">((resolve) => {
        stopWait.current = () => resolve("changed");
      });
      const read = await Promise.race([openBase.lookups, changed]);
      // The insurer names go into the context only when their read has finished. No request waits for them here.
      const insurersNow = read === "changed" ? undefined : await settledNow(openBase.insurers);
      const accountInsurersNow = read === "changed" ? undefined : await settledNow(openBase.accountInsurers);
      stopWait.current = undefined;
      if (!mounted.current) return;
      if (read === "changed") {
        if (!current()) {
          running.current = false;
          return setBusy(false);
        }
        return drop();
      }
      if (!current()) {
        running.current = false;
        return setBusy(false);
      }
      if (!isOpenBase(openBase)) return drop();
      // After a save, the base holds the save response. The request starts from a read of the Saved set from Core, so the
      // context never comes from an older set (plan Task 8 of slice 2a). A failed read stops the request and says so.
      const again = await freshBase(openBase, api);
      if (!mounted.current) return;
      if (!current()) {
        running.current = false;
        return setBusy(false);
      }
      if (again.kind === "changed") {
        // The reason names what changed the base: another save, a retire, or another open.
        running.current = false;
        setBusy(false);
        return sayWhy(sentence(baseReason(openBase), TEXT.sendAgain));
      }
      if (again.kind === "failed") {
        running.current = false;
        setBusy(false);
        jobs.end(job, "failed");
        return stopWith("Load", sentence(TEXT.loadAgainFailed, again.detail, TEXT.notSent), openBase.sources);
      }
      const used = again.base;
      if (!isOpenBase(used)) return drop();
      // The read again shows as the question-set source of the request, with its time and its counts.
      const fromRead = (edit: EditBase): EditBase =>
        again.source ? { ...edit, sources: edit.sources.map((item) => (item.id === again.source?.id ? again.source : item)) } : edit;
      let base = fromRead(withLookups(used, read, identity.environment, insurersNow, accountInsurersNow));

      // Code reads the items "<SystemId> - <old> => <new>" of the request (slice 15 Task 4). A request with only items
      // makes no model call. A mixed request sends its other words to the model, with the item changes (Task 5).
      const list = readSystemIdList(text, base.set);
      const byCode = isListOnly(list);
      const sent = modelRequest(text, list);
      // The context holds the fields that the spec decision table lists, the risk group and insurer names, the account
      // insurer names, and the lookup shortlist of the words that go to the model. No other part of the set goes out.
      // The answer "1" names no lookup, so the shortlist also takes the words of the question that it answers.
      const answered = chat?.fromChat.answered;
      const context = curatedContext(base.set, base.lookups ?? [], answered === undefined ? sent.request : `${sent.request}\n${answered}`, base.insurers, base.accountInsurers);
      // The record of the previous proposal goes out only for the same session and scheme (slice 2a Task 9).
      const subject = previousSubject(identity, used.schemeId);
      // A request of the chat has no record. The record holds words that the proposal does not show, and that no check saw.
      const prior = !chat && previous.current?.subject === subject ? previous.current.record : undefined;
      let outcome: Outcome;
      if (byCode) {
        outcome = { kind: "reply", reply: { changes: [], model: "", durationMs: 0, issues: [] } };
        running.current = false;
      } else {
        try {
          outcome = await runAct(jobs.send(job), sent.request, context, prior, sent.listChanges, { signal: chat?.signal, answered, check: chat?.check });
        } catch {
          outcome = { kind: "failed", reason: TEXT.unexpected };
        } finally {
          running.current = false;
        }
      }

      if (!mounted.current) return;
      setBusy(false);
      if (!current()) return;
      if (!isOpenBase(used)) return drop();
      if (outcome.kind === "refused") {
        jobs.end(job, "failed");
        return chat?.tell(outcome);
      }
      if (outcome.kind === "failed") {
        jobs.end(job, "failed");
        // A 400 can come from a record that the Worker refuses. Drop the record, so that it never blocks the next request.
        if (outcome.status === 400) previous.current = undefined;
        return stopWith("Act", outcome.reason, base.sources);
      }

      const { changes: reply, model, durationMs, issues } = outcome.reply;
      // For a mixed request, a not-scheme-edit reply is about the other words only. Assist drops it and keeps the item
      // changes. When no change of the model is left, the proposal says so (OTHER_WORDS_ISSUE).
      const mixed = list.items.length > 0 && !byCode;
      const modelChanges = mixed ? reply.filter((change) => change.op !== "not-scheme-edit") : reply;
      const otherWordsLost = mixed && modelChanges.length === 0;
      // An unreadable reply gives no change. For a mixed request, one warning that does not block takes the place of the
      // unreadable issue, because the item changes are complete without the other words.
      const unreadable = issues.some((issue) => issue.id === "act:unreadable-change");
      const otherWordsIssue = unreadable ? OTHER_WORDS_UNREADABLE_ISSUE : OTHER_WORDS_ISSUE;
      // All the system id changes of the request form one change, first, so they make one proposal with one Confirm
      // (slice 15 Task 15). The item changes of the list come first in it, then those of the model (Task 5). The other
      // changes follow in the queue, with the new names of the request. The items of the list keep their numbers.
      const ordered = requestChanges(list, modelChanges);
      const { changes } = ordered;
      changes.forEach((change, index) => quotes.current.set(change, ordered.quotes[index] ?? [change]));
      // The changes as the list reader and the model gave them, with the names of the set that the request read, and with
      // no exact repeat of a list change.
      const replyChanges = ordered.given;
      // A request that is not a scheme edit gives no proposal. parseChanges allows this item only as the one item.
      const first = changes[0];
      if (first?.op === "not-scheme-edit") {
        if (chat) return chat.tell({ kind: "not-scheme-edit", reason: first.reason });
        return notSchemeEdit.current(first.reason, { token, sources: base.sources, method: { kind: "model", model, task: "scheme-edit", durationMs } });
      }
      // A risk group insurer change needs the scheme's insurer list to find the id. An add of an insurer also needs the
      // account's insurer list. Only then does the proposal wait for the reads. A change of the open base stops the wait.
      if ((needsInsurers(first) && base.insurers === undefined) || (needsAccountInsurers(first) && base.accountInsurers === undefined)) {
        // The composer stays busy, so no second request starts during the wait.
        running.current = true;
        setBusy(true);
        const stopped = new Promise<"changed">((resolve) => {
          stopWait.current = () => resolve("changed");
        });
        const reads = await insurerReads(used, first, stopped);
        stopWait.current = undefined;
        running.current = false;
        if (!mounted.current) return;
        setBusy(false);
        if (!current()) return;
        if (reads === "changed" || !isOpenBase(used)) return drop();
        base = fromRead(withLookups(used, read, identity.environment, reads.insurers, reads.accountInsurers));
      }

      // Code finds the matches of the request kind in the set that the request read, and compares them with every
      // change of the reply. The model text never sets the match list.
      // The view is built here, once, from the base that the request read, so later proposals show the same page names.
      const statement = planCoverage(base.set, text, replyChanges);
      const coverage = statement ? requestCoverage(statement, base.set) : undefined;
      // This proposal is the previous proposal of the next request on the same subject. A reply with no change, or a
      // request that is not a scheme edit, keeps the record of the proposal before it.
      // The browser reads the record with the reader of the Worker, and keeps it only when it reads. A record above a limit
      // is not cut: Assist keeps no record, and the next request goes without one.
      if (changes.length > 0 && !chat) {
        const read = readPreviousProposal(previousProposal(base.set, text, replyChanges));
        previous.current = read.ok ? { subject, record: read.previous } : undefined;
      }
      // The list of planned changes is built here, once, from the same set. It is read-only.
      const planned = planChanges(base, changes);
      // A system id change needs the places outside the set (slice 15 Task 3). The composer stays busy during the read.
      let outside: OutsideReads | undefined;
      let notes: NotesRead | undefined;
      if (changes.some((change) => change.op === "change-system-id" || change.op === "change-system-ids")) {
        running.current = true;
        setBusy(true);
        try {
          outside = await readOutsidePlaces(api, loggedFetch(session, fetch), used.schemeId, identity.environment, () => current() && isOpenBase(used));
          // Slice 15 Task 9: the endorsement step plans from the single read of each endorsement that names an old
          // system id.
          const systemIds = changes.flatMap((change) =>
            change.op === "change-system-id" ? [oldSystemId(change)] : change.op === "change-system-ids" ? change.items.map((item) => oldSystemId(item.change)) : [],
          );
          outside = await readFlaggedEndorsements(api, base.set, systemIds, outside, () => current() && isOpenBase(used));
          // A session that cannot write moves no note.
          if (!identity.readOnly) notes = await loadNotes(api, used.schemeId);
        } catch {
          // An unexpected error leaves the reads undefined. The proposal then blocks the save for each place.
          outside = undefined;
        } finally {
          running.current = false;
          if (mounted.current) setBusy(false);
        }
        if (!mounted.current) return;
        if (!current()) return;
        if (!isOpenBase(used)) return drop();
      }
      // The model picks the page of a new question. The chat and the proposal both name it when the words do not.
      const notNamed = chat ? pagesNotNamed(base.set, changes, [...chat.fromChat.words, answered ?? ""].join("\n")) : [];
      const chatName = (change: OneChange): string => {
        const title = change.op === "add-question" ? pageTitleOf(change.page, base.set, changes) : undefined;
        return title === undefined ? changeName(change) : `${changeName(change)} on the page ${JSON.stringify(title)}`;
      };
      // Proposal 1 holds change 1 on the open base. The other changes wait for its save.
      present({
        job,
        request: text,
        base,
        openBase: used,
        context,
        model,
        durationMs,
        issues,
        change: changes[0] ?? null,
        n: 1,
        of: changes.length,
        rest: changes.slice(1),
        afterSave: true,
        fold: `request-${identity.revision}-${nextRequest.current++}`,
        ...(coverage ? { coverage } : {}),
        ...(planned ? { planned } : {}),
        ...(byCode ? { byCode: true } : {}),
        // The issues of the list items show also for a mixed request.
        ...(list.items.length > 0 ? { listIssues: [...listIssues(list), ...(otherWordsLost ? [otherWordsIssue] : [])] } : {}),
        ...(outside ? { outside } : {}),
        ...(notes ? { notes } : {}),
        ...(chat ? { fromChat: { ...chat.fromChat, ...(notNamed.length > 0 ? { notNamed } : {}) }, onShown: (number: number, blocked: boolean, n: number, decidesNotes: boolean) => chat.tell({ kind: "proposal", number, n, blocked, changes: changes.map(chatName), canConfirm: !identity.readOnly, notNamed, ...(decidesNotes ? { decidesNotes } : {}) }) } : {}),
      });
    },
    [session, fetch, jobs, openBase, isOpenBase, freshBase, baseReason, begin, stop, say, setDraft, present],
  );

  const send = useCallback(
    async (text: string) => {
      if (running.current || !openBase || !text.trim()) return;
      const job = jobs.open();
      try {
        await runRequest(text, job);
      } finally {
        endUnlessWaits(job, "not-confirmed");
      }
    },
    [jobs, openBase, runRequest, endUnlessWaits],
  );

  // The same request from a tool of the chat (slice 13 Task 16). It stops at the proposal, as send does. With no proposal, the
  // view from before shows again. The words are messages of the person, and only code chooses them (said.ts).
  const sendFromChat = useCallback(
    async (fromChat: FromChat, signal: AbortSignal, check?: SentCheck): Promise<SchemeEditEnd> => {
      let end: SchemeEditEnd = { kind: "stopped" };
      if (running.current || !openBase || signal.aborted) return end;
      let token: number | undefined;
      const job = jobs.open();
      const stopNow = () => stopWait.current?.();
      signal.addEventListener("abort", stopNow);
      try {
        await runRequest(fromChat.words.join("\n"), job, { fromChat, signal, check, began: (given) => (token = given), tell: (given) => (end = given) });
      } finally {
        signal.removeEventListener("abort", stopNow);
        endUnlessWaits(job, "not-confirmed");
        if (token !== undefined) settle(token);
      }
      return end;
    },
    [jobs, openBase, runRequest, endUnlessWaits, settle],
  );

  // True when the proposal has a save that Confirm can run. A read-only session never writes.
  const canConfirm = useCallback(
    (id: string) => pending.current.has(id) && !session.identity.readOnly,
    [session],
  );

  // Slice 15 Task 12: true when the scheme of the proposal has a stored write of this user that did not finish. The
  // person continues or dismisses it before a new write, so that Assist does not lose the steps that are not done.
  const isBlockedByWrite = useCallback(
    (id: string) => {
      const save = pending.current.get(id);
      return save !== undefined && writes !== undefined && writes.blocks(save.base.schemeId);
    },
    [writes],
  );

  // The moves of the notes that need a decision, and if the person decided. Undefined when there is nothing to decide.
  const noteDecision = useCallback(
    (id: string) => {
      const moves = noteMoves.current.get(id);
      return moves !== undefined && needsDecision(moves) ? { moves, isDecided: leftNotes.has(id) } : undefined;
    },
    [leftNotes],
  );
  // Only the control of the person in the proposal calls this. No tool of the chat does.
  const decideNotes = useCallback((id: string, leave: boolean) => {
    const next = new Set(leftNow.current);
    if (leave) next.add(id);
    else next.delete(id);
    leftNow.current = next;
    setLeftNotes(next);
  }, []);

  // The step functions of a proposal, in the order of its steps, and the cleanup of the run. Only the Confirm handler
  // calls this, once for each Confirm. Each Confirm has its own edit lock: step 1 takes it, and the cleanup releases it
  // after the last step (plan Task 21). included tells which steps the person included, for the stored plan.
  const stepRuns = useCallback(
    (id: string, included: (n: number) => boolean = () => true): { steps: StepFn[]; cleanup: RunCleanup } | undefined => {
      const save = pending.current.get(id);
      if (!save || !canConfirm(id) || isBlockedByWrite(id)) return undefined;
      // The save of the question set alone can show a note on the wrong question, so no step runs before the decision.
      const moves = noteMoves.current.get(id);
      if (moves !== undefined && needsDecision(moves) && !leftNow.current.has(id)) return undefined;
      // The mark comes before step 1, because the run can wait for the release of the edit lock of the run before it.
      writing.current.add(id);
      const job = jobOf.current.get(id);
      // Slice 15 Task 12: a plan with a step outside the set goes to browser storage. Step 1 stores it before it runs,
      // and each step stores its state before and after it runs. A plan with the set save and Publish only does not
      // go to storage: it has no step to continue after a reload, as in slice 2.
      const schemeId = save.base.schemeId;
      const api = jobs.clientOf(job);
      const plan = save.writePlan;
      const recorder = plan !== undefined && plan.steps.some((step) => !SET_OPERATIONS.has(step.operation)) ? writes : undefined;
      const recorded = (n: number, run: StepRun): StepRun => {
        if (!recorder || !plan) return run;
        return async () => {
          // The plan holds the hash of the confirmed set, so a continue can tell if a save with no clear result landed.
          if (n === 1) recorder.start({ ...storedWritePlan(plan, session.identity.environment, session.identity.userId, included), intendedHash: parsedSetHash(save.newSet) }, api);
          recorder.step(schemeId, n, "running");
          let outcome: Awaited<ReturnType<StepRun>>;
          try {
            outcome = await run();
          } catch (error) {
            recorder.step(schemeId, n, "outcome unknown");
            throw error;
          }
          recorder.step(schemeId, n, outcome.state, outcome.records);
          return outcome;
        };
      };
      const lock = createEditLock(api, { schemeId: save.base.schemeId, userId: session.identity.userId });
      // What step 1 gave: the set that the save returned, and the base that it became. The Publish step compares
      // the published set with that set.
      let savedSet: QuestionSet | undefined;
      // The hash of the raw set that step 1 saved. A Publish after the other steps checks the saved set with it.
      let savedHash: string | undefined;
      let savedBase: OpenBase | undefined;
      // The state of the Publish step when it ran, and its number. Slice 15 Task 13: Publish is step 2, or the last
      // step on a hidden scheme.
      let published: StepState | undefined;
      const publishN = (plan && publishStepNumber(plan)) ?? 2;
      // True when other steps run between the set save and Publish, as on a hidden scheme (Task 13, review O3).
      const publishAfterOthers = plan !== undefined && plan.steps.findIndex((step) => step.operation === "question-set.publish") > 1;
      const onSaved = (set: QuestionSet, raw: unknown) => {
        savedSet = set;
        savedHash = rawSetHash(raw);
        recorder?.savedHash(schemeId, savedHash);
        const next = replaceBase(save.base, set, raw);
        savedBase = next;
        if (next) savedBases.current.set(id, next);
        // The next change of the queue applies to this base only.
        const queue = queues.current.get(id);
        if (queue && next) queue.next = next;
        if (mounted.current) setSavedSets((current) => new Map(current).set(id, set));
      };
      // After a publish, Core's saved read gives the published template, because its row is newer than the saved file
      // (QSA/DAL/QuestionSetsData.cs:213-217). That read has the id of the new row, which the set from step 1 does not
      // have. So the published read becomes the base, and the next save compares the saved set that it reads again
      // with it. If the saved read differs anyway, that check stops the save, and nothing is written.
      const onPublished = (set: QuestionSet, raw: unknown) => {
        if (!savedBase) return;
        const next = replaceBase(savedBase, set, raw);
        if (next) savedBases.current.set(id, next);
        const queue = queues.current.get(id);
        if (queue && next) queue.next = next;
      };
      const saveRun: StepFn = {
        operation: "question-set.save",
        // An unclear save may still land at Core, so it retires the base. A throw is unclear too.
        run: recorded(1, async () => {
          const queue = queues.current.get(id);
          if (queue) queue.saving = true;
          // The person confirmed the moves of the proposal. With other notes now, nothing is saved.
          if (moves !== undefined) {
            const now = planNoteMoves(await loadNotes(api, schemeId), moves.changes, save.base.set);
            if (now === undefined || !sameNoteMoves(moves, now)) {
              const message = now?.failed !== undefined ? `${MOVE_NOTES_TEXT.notReadBefore}\n${now.failed}` : moves.failed !== undefined ? MOVE_NOTES_TEXT.changedRead : MOVE_NOTES_TEXT.changedBefore;
              return { state: "not run", message };
            }
          }
          try {
            const outcome = await saveStep({ api, pending: save, isCurrentBase: isOpenBase, onSaved, lock });
            // The save landed, so the job is confirmed, also when the page closes before the run ends.
            if (changeMade([{ ...outcome, n: 1 }])) jobs.made(job);
            if (outcome.state === "outcome unknown") retireBase(save.base);
            return outcome;
          } catch (error) {
            retireBase(save.base);
            throw error;
          }
        }),
      };
      const publishRun: StepFn = {
        operation: "question-set.publish",
        // The runner runs this step only when it is included and each step that it depends on is "done". A publish
        // with an unclear result does not retire the base: see publishStep.
        // A risk group insurer change also reads the risk group records after the publish. No other change does.
        run: recorded(publishN, async () => {
          // After the other steps, Assist publishes only the set that step 1 saved, as the continue does.
          if (publishAfterOthers) {
            const check = await checkSavedUnchanged(api, save.base.schemeId, savedHash);
            if (!check.ok) {
              published = check.outcome.state;
              return check.outcome;
            }
          }
          const outcome = await publishStep({ api, schemeId: save.base.schemeId, saved: savedSet, onPublished, insurerCheck: save.insurerCheck });
          published = outcome.state;
          return outcome;
        }),
      };
      // Slice 15 Tasks 6, 8, and 9: a step outside the set. The plan makes it depend on each step before it, so the
      // runner stops it after a failure. On a visible scheme, Publish comes before it (Task 13). A Publish that ran and
      // is not "done" stops it here too.
      const outsideRun = (step: WriteStep): StepFn => ({
        operation: step.operation,
        run: recorded(step.n, async () => {
          if (published !== undefined && published !== "done") return { state: "not run", message: RUNNER_TEXT.dependsOn(publishN) };
          if (step.operation === "rules.update") return ruleStep({ api, environment: session.identity.environment, step });
          if (step.operation === "ratings.replace") return ratingStep({ api, step });
          if (step.operation === "notes.move") {
            return moveNotes({ api, schemeId, records: step.records.flatMap((record) => (record.kind === "note" ? [record] : [])), onFile: (file) => onNotesFile?.(schemeId, file) });
          }
          return textStep({ api, step });
        }),
      });
      // The functions in the order of the plan, so that they match the steps of the proposal. A save with no plan has
      // the set save and the Publish of slice 2.
      const steps: StepFn[] = plan
        ? plan.steps.map((step) => (step.operation === "question-set.save" ? saveRun : step.operation === "question-set.publish" ? publishRun : outsideRun(step)))
        : [saveRun, publishRun];
      return { steps, cleanup: lock.release };
    },
    [jobs, session, canConfirm, isBlockedByWrite, writes, replaceBase, isOpenBase, retireBase, onNotesFile],
  );

  // After the last save of a request, read the Saved set from Core again (plan Task 8 of slice 2a). The context pane of
  // the proposal and the next request use the read. A failed read says so in the conversation. The next request then
  // reads again before it sends anything. A base that is no longer open gets no read.
  const readAfterSave = useCallback(
    async (id: string, after: OpenBase, client: ApiClient) => {
      const again = await freshBase(after, client);
      if (!mounted.current) return;
      if (again.kind === "read") {
        setSavedSets((current) => new Map(current).set(id, again.base.set));
        const { source } = again;
        if (source) setSavedReads((current) => new Map(current).set(id, { ...source, id: READ_AGAIN_SOURCE_ID, name: READ_AGAIN_NAME }));
      }
      else if (again.kind === "failed") say("assist", sentence(TEXT.readAgainFailed, again.detail, TEXT.showsSaved));
    },
    [freshBase, say, setSavedReads],
  );

  // After the Confirm run of a proposal: show the next change of its queue, or drop the queue and say why. The next
  // change applies only when step 1 is "done", so its read-back matches, and the returned set is still the open base.
  // It makes no model call. The run ends after the Publish step too, whatever its result. So the next proposal never
  // shows while the publish runs, and two writes of one request never overlap (plan Task 10). An included Publish step
  // that is not "done" drops the later changes too (runDecision).
  const continueAfter = useCallback(
    async (id: string, run: ConfirmRun, job: JobContext | undefined) => {
      const save = run.result.steps.find((result) => result.n === 1);
      const sayLine = (line: SavedLine) => say("assist", ORDER_TEXT.saved(line.n, line.of, line.proposal, line.detail), undefined, undefined, undefined, line.fold);
      const queue = queues.current.get(id);
      const after = savedBases.current.get(id);
      savedBases.current.delete(id);
      if (!queue) {
        // The last change of a request. Its saved line has the same gate as the others: a save that is "done".
        const last = lastLines.current.get(id);
        lastLines.current.delete(id);
        if (last && save?.state === "done") sayLine(last);
        if (save?.state === "done" && after) await readAfterSave(id, after, jobs.clientOf(job));
        return;
      }
      queues.current.delete(id);
      const { n, of } = queue;
      // Slice 15 Task 13: Publish is step 2, or the last step on a hidden scheme.
      const plan = pending.current.get(id)?.writePlan;
      const publishN = (plan && publishStepNumber(plan)) ?? 2;
      const publish = run.result.steps.find((result) => result.n === publishN);
      // The first step between the set save and Publish that did not finish, for the reason of the drop (Task 13).
      const notDone = plan?.steps.find((step) => step.n > 1 && step.n < publishN && run.result.steps.find((result) => result.n === step.n)?.state !== "done");
      const stoppedAt = notDone ? { step: notDone.n, name: WRITE_RESUME_TEXT.operation[notDone.operation] } : undefined;
      const next = queue.next;
      // The decision reads the open base now, each time that it runs.
      const decide = (): RunDecision =>
        runDecision({
          save,
          next: next === undefined ? "none" : isOpenBase(next) ? "open" : "replaced",
          baseOpen: isOpenBase(queue.base),
          // A save that did not run because the base changed gives the reason of that change.
          olderBase: save?.state === "not run" && save.message === SAVE_TEXT.olderBase,
          baseReason: () => baseReason(next ?? queue.base),
          n,
          of,
          publish,
          ...(stoppedAt ? { stoppedAt } : {}),
        });
      const savedLine = () => sayLine(queue.line);
      const drop = (decision: RunDecision) => {
        if (decision.kind !== "drop") return;
        // A save that passed says so first, so the person knows that change n is saved.
        if (decision.saved) savedLine();
        say("assist", droppedText(decision.reason, n, of));
      };
      const first = decide();
      if (first.kind === "drop" || next === undefined) return drop(first);
      const identity = session.identity;
      // The lookups of the base are the read of its open. The promise is already settled. The insurer read of the open
      // is awaited only when a later change sets an insurer.
      const read = await next.lookups;
      // A change of the open base, such as a new open, stops the wait. decide() then drops the later changes.
      const stopped = new Promise<"changed">((resolve) => {
        stopQueueWait.current = () => resolve("changed");
      });
      const reads = await insurerReads(next, queue.changes[0], stopped);
      stopQueueWait.current = undefined;
      const { insurers, accountInsurers } = reads === "changed" ? { insurers: undefined, accountInsurers: undefined } : reads;
      if (!mounted.current || session.current() !== identity) return;
      const again = decide();
      if (again.kind === "drop") return drop(again);
      // The panel moves to the next proposal, so the conversation says that the save passed.
      savedLine();
      const [change, ...rest] = queue.changes;
      present({
        job: queue.job,
        request: queue.request,
        base: withLookups(next, read, identity.environment, insurers, accountInsurers),
        openBase: next,
        context: queue.context,
        model: queue.model,
        durationMs: queue.durationMs,
        issues: [],
        change: change ?? null,
        n: n + 1,
        of,
        rest,
        afterSave: true,
        fold: queue.line.fold,
        ...(queue.coverage ? { coverage: queue.coverage } : {}),
        ...(queue.byCode ? { byCode: true } : {}),
        ...(queue.outside ? { outside: queue.outside } : {}),
        ...(queue.fromChat ? { fromChat: queue.fromChat } : {}),
        // The save of change n passed its read-back.
        ...(queue.planned ? { planned: markChange(queue.planned, n, "saved") } : {}),
      });
    },
    [session, jobs, isOpenBase, baseReason, say, present, readAfterSave],
  );

  // The run of the proposal ended. The job ends too, unless the next change of the request waits for its Confirm.
  const afterRun = useCallback(
    async (id: string, run: ConfirmRun) => {
      const job = jobOf.current.get(id);
      jobOf.current.delete(id);
      writing.current.delete(id);
      if (changeMade(run.result.steps)) jobs.made(job);
      try {
        await continueAfter(id, run, job);
      } finally {
        if (job) endUnlessWaits(job, "failed");
      }
    },
    [jobs, continueAfter, endUnlessWaits],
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

  // The questions that the save of a proposal adds, and the set before it. A new or a duplicated question can have the system id of
  // an old note (slice 13 Task 28).
  const newQuestions = useCallback((id: string) => {
    const save = pending.current.get(id);
    return save === undefined ? undefined : { names: newQuestionNames(save.base.set, save.newSet), set: save.base.set };
  }, []);

  // The item of the change of a proposal, in the set that its save writes.
  const changedItem = useCallback((id: string) => {
    const [save, change] = [pending.current.get(id), changes.current.get(id)];
    return save === undefined || change === undefined ? undefined : itemOfChange(change, save.newSet, save.base.scheme);
  }, []);

  return { busy, newQuestions, changedItem, noteDecision, decideNotes, progress: jobs.progress, send, sendFromChat, canConfirm, isCurrent, isRetired: isRetiredProposal, isBlockedByWrite, stepRuns, afterRun, savedSets, savedReads };
}
