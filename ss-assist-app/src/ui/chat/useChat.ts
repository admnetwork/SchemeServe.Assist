import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { readOnlyApi } from "../../client/read-client";
import { StaleSessionError, type Session } from "../../client/session";
import { startLine } from "../../client/session-log";
import { writeCount } from "../../client/write-count";
import { NO_DATA, readyToSend, UNKNOWN_LABEL, withoutUnfinished, type ChatPrivacy } from "../../domain/chat/hide-request";
import { CHAT_TOOLS, runCall, type ToolOutcome } from "../../domain/chat/registry";
import { caseFacts, MAX_CALLS_PER_MESSAGE, type ChatMode, type ChatTurnMessage } from "../../domain/chat/request";
import { keepShared, sourcesOf, START_SHARES, type CallStamp, type Shares, type Stamp } from "../../domain/chat/sources";
import { claimsOpened, claimsProposal, noProposalResult, nothingOpenedResult } from "../../domain/chat/proposal-claim";
import { conversationOf } from "../../domain/chat/said";
import type { ChatPorts, ChatProposal, ChatState, SentCheck, OpenScheme, Personal, ToolCall } from "../../domain/chat/tool";
import { openCase as openCaseTool } from "../../domain/chat/tools/views";
import { proposeStatus } from "../../domain/chat/tools/propose-case";
import { proposeScheme } from "../../domain/chat/tools/propose-scheme";
import { openScheme as openSchemeTool, openSchemeKey, openSchemeMessages, readOpenScheme } from "../../domain/chat/tools/scheme";
import { afterReply, continueTurn, MAX_CALLS_AT_ONCE, MAX_MODEL_CALLS, NEW_TURN, pauseBeforeRest, type CallContext, type PauseReason, type PauseStep, type RunStep, type TurnState } from "../../domain/chat/turn";
import { knownValues, LABEL_KINDS, type KnownValue } from "../../domain/privacy/known-values";
import { createLabels } from "../../domain/privacy/labels";
import { errorCodeOf, type ErrorCode } from "../../domain/session-log/log";
import type { JobOutcome } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import type { FromChat, Loop } from "../useLoop";
import { localToday } from "../../jobs/case/useCaseRequest";
import { useJobs } from "../../jobs/usage/useJobs";
import { chatPorts, newReadStore, type ReadStore } from "./chat-ports";
import { createReply, type ChatReply } from "./chat-reply";
import type { DataChoice } from "./chat-settings";
import { sendChat, type SendErrorKind } from "./send-chat";
import { guardViews } from "./tool-handlers";

// The conversation with Assist (slice 13 Task 10). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "One turn".
// The browser runs the loop: one model call, then the tool calls of its reply, then the next model call. The tools read and
// show only. The history is in page memory, and nothing writes it to browser storage.
//
// Only the current turn can change anything. Stop, a new conversation, a new session, and an unmount end the turn at once.
// After each wait, a turn that ended does nothing more.
//
// The history has the real values. With "Hide personal data", sendChat puts labels in each request, and this hook keeps the
// labels in page memory (slice 13 Task 12). Each result of the history has a stamp of its source, and each
// reply with calls has a stamp of what its request could hold (slice 13 Task 14). Before each request, the results and the
// arguments of a source that the person does not share now go out of the history for good. A new conversation, a new session, and an unmount clear them.

const AGAIN = "Send a message to try again.";

export const CHAT_TEXT = {
  stopped: "You stopped this reply.",
  paused: {
    "model-calls": `Assist paused after ${MAX_MODEL_CALLS} model calls.`,
    "repeated-call": "Assist paused, because the model asked for the same thing twice.",
    "many-calls": `Assist paused after ${MAX_CALLS_AT_ONCE} reads, because the model asked for many reads at once.`,
  } satisfies Record<PauseReason, string>,
  continue: "Continue",
  fast: "Try in Fast",
  again: "Send again",
  deepCut: "The Deep reply stopped before its end.",
  deepTime: "The Deep reply reached its time limit.",
  deepLost: "The connection ended before the end of the Deep reply.",
  cut: "The reply stopped before its end. Send a message to go on.",
  tooManyCalls: `The model asked for more than ${MAX_CALLS_PER_MESSAGE} reads at once, so Assist ran none of them. Send a message to go on.`,
  unexpected: `Assist stopped because of an unexpected error. ${AGAIN}`,
  sessionEnded: "The session ended, so this reply stopped.",
  errors: {
    "time-limit": "The reply reached its time limit. Ask a smaller question.",
    "rate-limited": "The model is busy. Wait a minute, then send a message to try again.",
    "too-many-requests": "Your chat made too many model calls in one minute. Wait a minute, then send a message to go on.",
    unavailable: `The model is not available. ${AGAIN}`,
    "no-binding": "The model is not set up on this server.",
    "bad-reply": `The model gave a reply that Assist cannot read. ${AGAIN}`,
    "bad-request": "The model refused the request. Start a new conversation.",
    "too-large": "The conversation is too large. Start a new conversation.",
    repeated: "The model repeated itself, so Assist stopped the reply. Send the message again.",
    failed: `The model call failed. ${AGAIN}`,
    lost: `The connection ended before the end of the reply. ${AGAIN}`,
    unreachable: `Assist could not reach the Assist server. ${AGAIN}`,
    "not-hidden": "Assist could not hide the personal data, so it sent nothing to the model. Start a new conversation.",
    refused: "The Assist server refused the message. Reload the page if it happens again.",
  } satisfies Record<SendErrorKind, string>,
  // With "Hide personal data", nothing goes out while Assist does not know the personal data of a case that the page opened.
  caseReading: (caseId: number) => `Assist sent nothing to the model, because it still reads case ${caseId}. Wait until the case is open. Then send the message again.`,
  // isOpen is true while that case is open. A new conversation then does not help.
  caseNotRead: (caseId: number, isOpen: boolean) =>
    `Assist sent nothing to the model. It could not read all of case ${caseId}, so it cannot hide the personal data of that case. Open the case again, or choose "Use real data" and send a new message.${isOpen ? "" : " You can also start a new conversation."}`,
  // The same for the submission of the ingest form (slice 13 Task 20).
  // earlier: the submission is not open now. held: a request of this conversation held this submission, so its removal does not help.
  // cleaning and earlier come only for a submission that a request held.
  formBlocks: (state: Exclude<KnownForm["state"], "read"> | "earlier", held: boolean) => {
    const cause = { reading: "Assist still works on the submission", cleaning: "Assist has no answers of the submission yet", "not-read": "Assist has no answers of the submission", earlier: "Assist has no answers of an earlier submission" }[state];
    const way = {
      cleaning: 'Finish the clean copy and wait until the answers show, or choose "Use real data".',
      reading: `Wait until the answers show${held ? "" : ", or remove the submission"}.`,
      "not-read": held
        ? 'Answer by hand or map a clean copy, if the panel offers it. You can also remove the submission and start a new conversation, or choose "Use real data".'
        : 'Remove the submission, or choose "Use real data".',
      earlier: 'Start a new conversation, or choose "Use real data".',
    }[state];
    return `Assist sent nothing to the model. ${cause}, so it does not know which personal data to hide. ${way} Then send the message again.`;
  },
  // With "Hide personal data", the words of the person for a scheme edit hold a value that code hides (slice 13 Task 16). The text
  // names the kinds, and never the value.
  // The reply says that a proposal is open, and none is.
  noProposal: "No proposal is open for this message. Ask again, or say the change in one message.",
  // The reply says that the chat opened a form or a view, and it called no tool for that.
  nothingOpened: "The chat opened no form or view for this message. Ask again, or open it in the page.",
  // inQuestion is true when only the question that the person answered holds one.
  schemeChanged: "Assist did not go on, because you opened another scheme or closed the scheme after your message. Write the request again for the scheme that is open now.",
  wordsHoldData: (kinds: readonly string[], inQuestion = false) =>
    `Assist made no proposal, and sent nothing to the scheme edit. ${inQuestion ? "The question that you answered holds" : "The words for the change hold"} personal data: ${kinds.join(", ")}. Write the ${inQuestion ? "whole request in one message" : "request again"} without it, or choose "Use real data" and send the request again.`,
  // The person selected "Hide personal data" after the scheme edit started.
  dataChanged: "You changed the use of personal data, so Assist made no proposal, and sent nothing to the scheme edit. Send the request again.",
  // A new proposal needs the messages of the open one, so the same request without the value does not help.
  openHoldsData: (kinds: readonly string[], draft: number) =>
    `Assist made no proposal, and sent nothing to the scheme edit. Your earlier messages for proposal ${draft} hold personal data: ${kinds.join(", ")}. A new proposal takes the place of proposal ${draft}, so it needs these messages. Choose "Use real data" and send the request again, or select "New conversation" and write the whole request without it.`,
  // A note holds no data of a client, with each data choice.
  noteHoldsData: (kinds: readonly string[]) =>
    `The note editor did not open. The draft holds what looks like personal data: ${kinds.join(", ")}. A note must have none, because each administrator of the account can read it. Write the draft again without it.`,
  // The status line for a screen reader.
  status: {
    started: "Assist started a reply.",
    complete: "The reply is complete.",
    stopped: "The reply stopped.",
    paused: "The reply paused.",
    failed: "The reply failed.",
  },
  notRun: "Did not run",
} as const;

// The results that code gives to the model for a call with no result of its own.
const NO_RESULT = {
  stopped: "The person stopped the turn. The result of this call is not known.",
  newMessage: "This call did not run. The person sent a new message in place of Continue.",
  sessionEnded: "The session of the person ended. The result of this call is not known.",
  failed: "Assist stopped because of an unexpected error. The result of this call is not known.",
} as const;

type Turn = {
  job: JobContext;
  reply: ChatReply;
  controller: AbortController;
  // The mode of its message. A change of the switch does not reach it. The offer of Fast sets it for this turn only.
  mode: ChatMode;
  // True when the model gets labels. It can turn on during the turn, and never off.
  hide: boolean;
  // The calls of the last model reply with a label that code did not give.
  unknown: ReadonlySet<string>;
  // What the request of the last model reply with calls could hold.
  asked?: CallStamp;
  // The log line of the model call that runs now.
  log?: ReturnType<typeof startLine>;
  // The message of the person that started the turn, and the number of the proposal that a tool made for it.
  said: string;
  message: ChatTurnMessage;
  proposed?: number;
  // True after the model heard that its reply names a proposal that does not exist. It hears so one time in a turn.
  corrected?: boolean;
  // True after a call of the tool for a proposal.
  calledPropose?: boolean;
  // The count of the model calls and the earlier tool calls.
  state: TurnState;
  // The text of the model call that runs now.
  text: string;
  // The part of each call of the last model reply, by the id of the call.
  parts: Map<string, number>;
  // The reads that the calls of one run can use again. A run after a pause starts with none.
  store: ReadStore;
};

// A turn that waits for the person. outcome is the outcome of its usage job when the person does not go on.
type Waiting = { turn: Turn; outcome: JobOutcome } & ({ kind: "pause"; step: PauseStep } | { kind: "fast" | "again"; partial: boolean });

// A choice of the person after a turn stopped early. take starts it.
export type ChatOffer = { label: string; take: () => void };

// The open case, for "Hide personal data". not-read: the read of its client, its answers, or its question set failed, so values
// has gaps.
export type KnownCase = { caseId: number; state: "read" | "reading" | "not-read"; values: readonly KnownValue[] };

// The open ingest form, for "Hide personal data" (slice 13 Task 20). id is the id of its submission. A form with no submission has
// none, and nothing of it is unread. form changes when another form takes its place, and answers when an answer changes. Both are absent
// before the form has answers. values reads the form as it was at the render of this object.
export type KnownForm = { id: string | undefined; state: "read" | "reading" | "cleaning" | "not-read"; form?: object; answers?: object; values: () => readonly KnownValue[] };

type ChatOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  loop: Pick<Loop, "addChat" | "dropChat" | "setDraft">;
  // The mode of the next message.
  mode: ChatMode;
  // The data choice of the person at this moment. Without it, no turn starts or goes on after a wait.
  dataNow: () => DataChoice | undefined;
  // The open case and the personal data that code knows of it. A new function means that the case or its values can be new.
  known?: () => KnownCase | undefined;
  // The open ingest form. A case can be open at the same time. A new function means that the form or its answers can be new.
  knownForm?: () => KnownForm | undefined;
  // The state of the page at the moment of a tool call.
  state: () => ChatState;
  // Open the scheme in the workspace. True when it is open. client reads only. The abort of signal cancels the open.
  openScheme: (scheme: OpenScheme, client: ApiClient, signal: AbortSignal) => Promise<boolean | "saved">;
  // The other view actions of the page (slice 13 Task 15). isCurrent is false after the turn ended. used has the sources with
  // personal data that this conversation used (slice 13 Task 16).
  viewsFor: (client: ApiClient, signal: AbortSignal, isCurrent: () => boolean, used: () => FromChat["used"]) => Omit<ChatPorts["views"], "openScheme">;
  // The person starts a turn, or lets it go on.
  onStart?: () => void;
};

const NO_CASE = () => undefined;
const NO_FORM = () => undefined;

// The tools that can open a scheme for the message of the person.
const OPENS_SCHEME: ReadonlySet<string> = new Set([openSchemeTool.name, openCaseTool.name]);

const PERSONAL_SOURCES = ["case", "submission"] as const;

// The kinds of the values in a text that code hides, such as "client name". hidden is the text with the labels in place of them.
function kindsIn(hidden: string): string[] {
  const kinds = LABEL_KINDS.filter((kind) => new RegExp(`\\[${kind} \\d+\\]`).test(hidden));
  return kinds.map((kind) => (kind === "National Insurance number" ? kind : kind === "Quoted text" ? "a text in the form of a label" : kind.toLowerCase()));
}

const isTool = (name: string): boolean => CHAT_TOOLS.some((tool) => tool.name === name);

// True when the session of the page is over.
const endsPage = (outcome: ToolOutcome): boolean => outcome.state === "failed" && (outcome.failure.kind === "session-ended" || outcome.failure.kind === "signed-out");

export function useChat({ session, fetch, onSessionEnded, loop, mode, dataNow, known = NO_CASE, knownForm = NO_FORM, state, openScheme, viewsFor, onStart }: ChatOptions) {
  const jobs = useJobs("chat", session, fetch);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Waiting | undefined>(undefined);
  const [status, setStatus] = useState("");
  const [started, setStarted] = useState(false);
  // The conversation for the model. Each assistant message with calls has a result for each call before the next request.
  const history = useRef<ChatTurnMessage[]>([]);
  // What the history says to the model: the open scheme as openSchemeKey, and the count of the writes at that time.
  // The stamps of the messages of the history, by the message.
  const stamps = useRef({ results: new WeakMap<ChatTurnMessage, Stamp>(), calls: new WeakMap<ChatTurnMessage, CallStamp>() });
  // writing is true when the history says that a write runs.
  const told = useRef<{ scheme?: string; writes?: number; writing?: boolean }>({});
  const current = useRef<Turn | undefined>(undefined);
  const waitingRef = useRef<Waiting | undefined>(undefined);
  const mounted = useRef(false);
  const latest = useRef({ onSessionEnded, state, openScheme, viewsFor, onStart });
  latest.current = { onSessionEnded, state, openScheme, viewsFor, onStart };
  const { addChat, dropChat, setDraft } = loop;
  // The labels of this conversation. isKnown is false when a read of the known values threw. Then no hidden text goes out.
  const [labels] = useState(createLabels);
  const isKnown = useRef(true);
  // The cases of this conversation that Assist could not read. A good read of the case, or a new conversation, removes one.
  const unread = useRef(new Set<number>());
  // The submissions whose answers code knows, by id, and those that a request of this conversation held. A reply can repeat a text of
  // a held one, so without its answers no hidden text can go out. forms has the submission of each result.
  const readForms = useRef(new Set<string>());
  const heldForms = useRef(new Set<string>());
  const forms = useRef(new WeakMap<ChatTurnMessage, string>());
  // The proposals of this conversation, by number: the message where the request starts, and the names of the changes.
  const made = useRef(new Map<number, Pick<ChatProposal, "message" | "changes">>());
  const stateNow = useCallback((): ChatState => {
    const { proposals, ...now } = latest.current.state();
    const own = proposals?.filter(({ number }) => made.current.has(number)).map((item) => ({ ...item, ...made.current.get(item.number) })) ?? [];
    return own.length > 0 ? { ...now, proposals: own } : now;
  }, []);
  // The open scheme of each message of the person. A tool of its turn can change it.
  const homes = useRef(new WeakMap<ChatTurnMessage, number | undefined>());
  // The sources with personal data that a request of this conversation held. A reply can repeat the data after its source goes off,
  // so only a new conversation clears it.
  const used = useRef(new Set<FromChat["used"][number]>());
  // True after a request of this conversation held a result that code cannot hide, such as the rows of a lookup. A later reply can
  // repeat a row in the arguments of a call. Only a new conversation clears it.
  const sawRows = useRef(false);
  const usedNow = useCallback(() => PERSONAL_SOURCES.filter((name) => used.current.has(name)), []);

  // Keep the known values for the whole conversation, also after the case closes.
  const learn = useCallback(() => {
    try {
      const now = known();
      if (!now) return;
      labels.know(now.values);
      if (now.state === "not-read") unread.current.add(now.caseId);
      else if (now.state === "read") unread.current.delete(now.caseId);
    } catch {
      isKnown.current = false;
    }
  }, [labels, known]);
  const learnNow = useRef(learn);
  learnNow.current = learn;
  useEffect(learn, [learn]);
  const knownRef = useRef(known);
  knownRef.current = known;

  // Each letter that the person types changes the form. So code takes its values before a request, and when the form closes, and
  // not at each change. Part of a name, such as "Jo", then gets no label. The values stay for the whole conversation.
  const formRef = useRef(knownForm);
  formRef.current = knownForm;
  const lastForm = useRef<KnownForm | undefined>(undefined);
  // The answers that the labels have already. The work on a large form takes time.
  const learned = useRef<object | undefined>(undefined);
  const learnForm = useCallback(
    (isRequest: boolean) => {
      try {
        const now = formRef.current();
        const last = lastForm.current;
        lastForm.current = now;
        const know = (form: KnownForm | undefined) => {
          if (form?.answers === undefined || form.answers === learned.current) return;
          labels.know(form.values());
          learned.current = form.answers;
        };
        if (last?.form !== now?.form) know(last);
        if (isRequest) know(now);
        // A clean copy step keeps what code knows of the submission.
        if (now?.id === undefined || now.state === "cleaning") return;
        if (now.state === "read") readForms.current.add(now.id);
        else readForms.current.delete(now.id);
      } catch {
        isKnown.current = false;
      }
    },
    [labels],
  );
  useEffect(() => learnForm(false), [learnForm, knownForm]);

  // Why no hidden text can go out now. Undefined when it can.
  const whyNot = useCallback((): string | undefined => {
    learnNow.current();
    learnForm(true);
    if (!isKnown.current) return CHAT_TEXT.errors["not-hidden"];
    const now = knownRef.current();
    if (now?.state === "reading") return CHAT_TEXT.caseReading(now.caseId);
    const form = formRef.current();
    if (form?.state === "reading") return CHAT_TEXT.formBlocks("reading", form.id !== undefined && heldForms.current.has(form.id));
    const [first] = unread.current;
    if (first !== undefined) return CHAT_TEXT.caseNotRead(first, now?.caseId === first);
    const unknown = [...heldForms.current].filter((id) => !readForms.current.has(id));
    const isOpen = form?.id !== undefined && unknown.includes(form.id);
    // The way out for an earlier submission is a new conversation, whatever is open now.
    if (unknown.length > (isOpen ? 1 : 0)) return CHAT_TEXT.formBlocks("earlier", true);
    // An answer that is read is known, so only the other states come here.
    return form && form.state !== "read" && (isOpen || form.state === "not-read") ? CHAT_TEXT.formBlocks(form.state, isOpen) : undefined;
  }, [learnForm]);

  const wait = useCallback((next: Waiting | undefined) => {
    waitingRef.current = next;
    setWaiting(next);
  }, []);

  // Give the open scheme to the model with each message of the person (always). In a turn, do so after a change of it or
  // after a write. With no open scheme, the model hears so only after a scheme was open or after a write.
  // An import makes many writes. The model hears once that a write runs, and once that it ended.
  const tellScheme = useCallback((always: boolean) => {
    const now = stateNow();
    const key = openSchemeKey(now);
    const writes = writeCount(session);
    const before = told.current;
    const writing = now.writing !== undefined;
    const starts = writing && before.writing !== true;
    const written = !writing && (before.writing === true || (before.writes !== undefined && before.writes !== writes));
    told.current = { scheme: key, writes, writing };
    if (key === before.scheme && !written && !starts && (!always || key === undefined)) return;
    const messages = openSchemeMessages(now, `page-${history.current.length}`, written, starts);
    history.current.push(...messages);
    const share = (now.shares ?? START_SHARES).scheme;
    // With the scheme off, the text has nothing of the scheme, so it can stay.
    if (share !== 0) stamps.current.results.set(messages[1], { shares: { scheme: share }, canHide: true });
  }, [session, stateNow]);

  // The open scheme, the sources, and the writes at this moment, for the test of a repeated call.
  const contextNow = useCallback((): CallContext => {
    const { scheme, opening, shares = START_SHARES, openCase, openingCase } = latest.current.state();
    return { schemeId: scheme?.schemeId, version: scheme?.version, opening: opening !== undefined, writes: writeCount(session), sources: [shares.scheme, shares.case, shares.submission, openCase?.openId ?? openingCase ?? ""].join(" ") };
  }, [session]);

  // Give a result to each call of the last assistant message that has none.
  const closeCalls = useCallback((turn: Turn, result: string) => {
    const messages = history.current;
    let at = messages.length - 1;
    while (at >= 0 && messages[at].role !== "assistant") at -= 1;
    const asked = messages[at];
    if (asked?.role !== "assistant" || !asked.calls) return;
    const answered = new Set(messages.slice(at + 1).map((message) => (message.role === "tool" ? message.callId : "")));
    for (const { id } of asked.calls) {
      if (answered.has(id)) continue;
      messages.push({ role: "tool", callId: id, content: result });
      const part = turn.parts.get(id);
      if (part !== undefined) turn.reply.setTool(part, { state: "not-run", line: CHAT_TEXT.notRun, result });
    }
  }, []);

  // Keep the text of the last model reply. An empty text goes nowhere, because the Worker refuses it. A reply that
  // ended early gets a mark, so that outgoingText sends a repetition at its end one time only.
  const keepText = useCallback((turn: Turn, isComplete = false): boolean => {
    const { text } = turn;
    turn.text = "";
    if (text.trim() === "") return false;
    history.current.push({ role: "assistant", content: text, ...(isComplete ? {} : { endedEarly: true }) });
    return true;
  }, []);

  // The end of a reply, for the session log. The time is that of the whole model call. A pause has no model call, so its line
  // has no time.
  const logReply = useCallback(
    (turn: Turn, code?: ErrorCode) => {
      const { log } = turn;
      turn.log = undefined;
      const line = { kind: "chat", code, correlationId: turn.job.jobId } as const;
      if (log) log(() => line);
      else startLine(session)(() => ({ ...line, ms: undefined }));
    },
    [session],
  );

  // The turn runs no more. The reply shows the note.
  const rest = useCallback((turn: Turn, note: string | undefined, said: string) => {
    current.current = undefined;
    turn.reply.set({ open: false, thinkingSince: undefined, note });
    setBusy(false);
    setStatus(said);
  }, []);

  const isCurrent = useCallback((turn: Turn) => current.current === turn && !turn.controller.signal.aborted && session.current() === session.identity, [session]);

  const schemeNow = () => latest.current.state().scheme?.schemeId;
  // The place of the first message of the person that belongs to the open scheme, with each message after it.
  const firstHere = useCallback(() => {
    const asked = history.current.filter((message) => message.role === "user");
    let at = asked.length;
    while (at > 0 && homes.current.get(asked[at - 1]) === schemeNow()) at -= 1;
    return at;
  }, []);

  // Run one call with the sources of this moment. When the person turned the source off, or opened another case, during the
  // read, the result does not go out, and a scheme does not open. The known values of a result get their labels before the
  // result enters the history. stamp is absent when the text has no data.
  const runShared = useCallback(
    async (turn: Turn, call: ToolCall, ports: ChatPorts): Promise<{ outcome: ToolOutcome; stamp?: Stamp }> => {
      const hides = () => turn.hide || dataNow() !== "real";
      const refuse = (result: (typeof NO_DATA)[keyof typeof NO_DATA]) => ({ outcome: { callId: call.id, state: "refused", ...result } as const });
      const tool = CHAT_TOOLS.find(({ name }) => name === call.name);
      // The arguments have the real values here, so a value that code would hide is a label of the model, or its own text.
      if (tool?.inAddress && hides()) {
        // whyNot also learns the values of a case that opened during a pause, so it comes first.
        // A reply with real data can use a value from an earlier text, also after its source went off.
        const isChecked = whyNot() === undefined && turn.asked?.hidden === true;
        if (labels.hideData(call.arguments) !== call.arguments) return refuse(NO_DATA.inAddress);
        if (!isChecked) return refuse(NO_DATA.notChecked);
      }
      const sources = tool ? sourcesOf(tool) : [];
      const sharesNow = () => latest.current.state().shares ?? START_SHARES;
      const before = sharesNow();
      const isShared = () => sources.every((name) => sharesNow()[name] === before[name]);
      const shared = guardViews(ports.views, isShared);
      // The history has the texts with their real values, as the page showed them. With "Hide personal data", the unfinished end of a
      // stopped reply does not go to the scheme edit.
      const isHidden = hides();
      const texts = isHidden ? history.current.map((message) => withoutUnfinished(message, labels)) : history.current;
      const { said, replied } = conversationOf(texts);
      const views: ChatPorts["views"] = {
        ...shared,
        // The words come from the history, so they have the real values and no label. The scheme edit has no labels, so with "Hide
        // personal data" words with a hidden value do not go to it.
        proposeScheme: async (words, answered) => {
          // The page shows the same text as the scheme edit gets. The check reads the whole text, because a cut can leave half of a value.
          const asked = answered === undefined ? undefined : conversationOf(texts.map(readyToSend)).replied;
          const check: SentCheck = (given) => {
            const sent = answered === undefined ? given : { ...given, answered };
            if (!hides()) return undefined;
            // The question was taken with real data, so it can end in half of a value, and the check cannot see a half.
            if (!isHidden) return CHAT_TEXT.dataChanged;
            const reason = whyNot();
            if (reason !== undefined) return reason;
            const text = JSON.stringify(sent);
            const hidden = labels.hideData(text);
            if (hidden === text) return undefined;
            const { answered: _question, ...rest } = sent;
            const own = JSON.stringify(rest);
            const { draft, proposals } = stateNow();
            const last = words[words.length - 1];
            if (draft !== undefined && proposals?.some(({ number }) => number === draft) && labels.hideData(own) !== own && labels.hideData(last) === last) return CHAT_TEXT.openHoldsData(kindsIn(hidden), draft);
            return CHAT_TEXT.wordsHoldData(kindsIn(hidden), labels.hideData(own) === own);
          };
          // The words also show in the proposal, so the check runs before the page starts. It runs again on the finished request.
          const reason = check({ request: words.join("\n"), ...(answered === undefined ? {} : { answered }) });
          if (reason !== undefined) return { ok: false, refused: reason };
          const shown = await shared.proposeScheme(words, asked, check);
          if (shown.ok) {
            turn.proposed = shown.data.proposal;
            made.current.set(shown.data.proposal, { message: said.length - words.length + 1, changes: shown.data.changes });
          }
          return shown;
        },
        // The values of the open case count too, so code learns them first.
        openNote: async (draft) => {
          learnNow.current();
          learnForm(true);
          const hidden = labels.hideData(draft.text);
          // An author of a note is a user of the account, and not a client. So only "Hide personal data" keeps that name out of a draft.
          const kinds = kindsIn(hidden).filter((kind) => hides() || kind !== "note author");
          return hidden === draft.text || kinds.length === 0 ? shared.openNote(draft) : { ok: false, refused: CHAT_TEXT.noteHoldsData(kinds) };
        },
        // Nothing of this goes to a model. The words show in the proposal only.
        proposeStatus: async (wanted) => {
          const shown = await shared.proposeStatus(wanted);
          if (shown.ok) {
            turn.proposed = shown.data.proposal;
            made.current.set(shown.data.proposal, { message: wanted.message, changes: [`Status ${wanted.status}`] });
          }
          return shown;
        },
      };
      if (call.name === proposeScheme.name || call.name === proposeStatus.name) turn.calledPropose = true;
      const saidFrom = firstHere();
      const outcome = await runCall(call, { ...stateNow(), hide: hides(), said, saidFrom, replied, proposed: turn.proposed }, { ...ports, views });
      if (endsPage(outcome)) return { outcome };
      if (!isShared()) return refuse(NO_DATA.changed);
      const personal: Personal | undefined = outcome.state === "done" ? outcome.personal : undefined;
      if (personal?.data) labels.know(knownValues(personal.data));
      if (personal && !personal.complete && hides()) return refuse(NO_DATA.notHidden);
      // With a source off, the tool did not run, so the result has nothing of it.
      if (sources.length === 0 || sources.some((name) => before[name] === 0)) return { outcome };
      return { outcome, stamp: { shares: Object.fromEntries(sources.map((name) => [name, before[name]])), canHide: personal?.complete ?? true } };
    },
    [dataNow, labels, whyNot, firstHere, stateNow],
  );

  // Run the calls of one reply, in order. False when the turn ended.
  const runCalls = useCallback(
    async (turn: Turn, calls: readonly ToolCall[]): Promise<boolean> => {
      const client = jobs.clientOf(turn.job);
      const { signal } = turn.controller;
      const reader = readOnlyApi(client);
      const views = {
        ...latest.current.viewsFor(reader, signal, () => isCurrent(turn), usedNow),
        openScheme: (scheme: OpenScheme) => (isCurrent(turn) ? latest.current.openScheme(scheme, reader, signal) : Promise.resolve(false)),
      };
      const ports = chatPorts({ client, session, store: turn.store, state: () => latest.current.state(), views, isCurrent: () => isCurrent(turn) });
      for (const call of calls) {
        const part = turn.parts.get(call.id);
        if (part !== undefined) turn.reply.setTool(part, { state: "running" });
        const log = startLine(session);
        const { outcome, stamp }: { outcome: ToolOutcome; stamp?: Stamp } = turn.unknown.has(call.id)
          ? { outcome: { callId: call.id, state: "refused", ...UNKNOWN_LABEL } }
          : await runShared(turn, call, ports);
        // The log takes the state and the name of the registry, and no argument or result.
        log(() => ({ kind: "tool", name: call.name, tools: CHAT_TOOLS, ...(outcome.state === "failed" ? { status: outcome.failure.status, code: errorCodeOf(outcome.failure.kind) } : outcome.state === "refused" ? { code: "refused" } : {}) }));
        if (endsPage(outcome)) {
          // Also after Stop: the session of the page is over, and not only the turn.
          if (mounted.current) latest.current.onSessionEnded();
          return false;
        }
        if (!isCurrent(turn)) return false;
        const message: ChatTurnMessage = { role: "tool", callId: call.id, content: outcome.text };
        history.current.push(message);
        if (stamp) stamps.current.results.set(message, stamp);
        const formId = stamp?.shares.submission === undefined ? undefined : formRef.current()?.id;
        if (formId !== undefined) forms.current.set(message, formId);
        // The result of open_scheme gives the scheme to the model.
        if (call.name === openSchemeTool.name && outcome.state === "done") told.current = { ...told.current, scheme: openSchemeKey(latest.current.state()) };
        if (outcome.state === "done" && OPENS_SCHEME.has(call.name)) homes.current.set(turn.message, schemeNow());
        if (part !== undefined) turn.reply.setTool(part, { state: outcome.state, line: outcome.line, result: outcome.text });
      }
      return true;
    },
    [jobs, isCurrent, session, runShared, usedNow],
  );

  // The turn from here to its end or its next pause. first has the tool calls that run first.
  const run = useCallback(
    async (turn: Turn, first?: RunStep): Promise<void> => {
      current.current = turn;
      turn.store = newReadStore();
      setBusy(true);
      wait(undefined);
      setStatus(CHAT_TEXT.status.started);
      turn.reply.set({ open: true, note: undefined });
      const { reply } = turn;
      const isOpen = () => session.current() === session.identity;
      const send = jobs.send(turn.job);
      // The words of the person are in the history, so the person can send them again with one button. That try has its own job.
      const fail = (note: string, isComplete = false) => {
        const partial = keepText(turn, isComplete);
        rest(turn, note, CHAT_TEXT.status.failed);
        jobs.end(turn.job, "failed");
        if (isOpen()) wait({ kind: "again", turn, partial, outcome: "failed" });
      };
      const pause = (step: PauseStep) => {
        logReply(turn, step.reason);
        rest(turn, CHAT_TEXT.paused[step.reason], CHAT_TEXT.status.paused);
        wait({ kind: "pause", turn, step, outcome: "not-confirmed" });
      };
      try {
        let next = first;
        for (;;) {
          if (next) {
            if (!(await runCalls(turn, next.calls))) return;
            const waits = pauseBeforeRest(next);
            if (waits) return pause(waits);
          }
          tellScheme(false);
          turn.text = "";
          reply.set({ thinkingSince: Date.now() });
          let asked: readonly ToolCall[] | undefined;
          // A change to "Hide personal data" covers this call too. A change to real data waits for the next message.
          if (dataNow() !== "real") turn.hide = true;
          const shares: Shares = latest.current.state().shares ?? START_SHARES;
          history.current = keepShared(history.current, stamps.current, shares, turn.hide, isTool);
          if (!turn.hide && history.current.some((message) => stamps.current.results.get(message)?.canHide === false)) sawRows.current = true;
          const sent: CallStamp = { shares, hidden: turn.hide, sawRows: sawRows.current };
          for (const message of history.current) {
            for (const name of PERSONAL_SOURCES) if (stamps.current.results.get(message)?.shares[name]) used.current.add(name);
            const formId = forms.current.get(message);
            if (formId !== undefined) heldForms.current.add(formId);
          }
          const body = { messages: history.current, mode: turn.mode, tools: CHAT_TOOLS.map((tool) => tool.name), today: localToday(), ...caseFacts(latest.current.state()) };
          const reason = turn.hide ? whyNot() : undefined;
          // With no labels, sendChat sends nothing.
          const privacy: ChatPrivacy = turn.hide ? { data: "hide", labels: reason === undefined ? labels : undefined } : { data: "real" };
          for (const part of turn.parts.values()) reply.setTool(part, { hidden: turn.hide });
          turn.log = startLine(session);
          for await (const event of sendChat(send, body, turn.controller.signal, privacy)) {
            if (!isCurrent(turn)) return;
            if (event.type === "thinking") {
              if (reply.get().thinkingSince === undefined) reply.set({ thinkingSince: Date.now() });
            } else if (event.type === "text") {
              turn.text += event.text;
              reply.addText(event.show);
            } else if (event.type === "end" && event.end === "complete") {
              asked = event.calls;
              turn.unknown = event.unknown;
              logReply(turn);
            } else {
              const cut = event.type === "end";
              logReply(turn, cut ? "cut" : event.error);
              if (turn.mode === "deep" && (cut || event.error === "time-limit" || event.error === "lost")) {
                const partial = keepText(turn);
                rest(turn, cut ? CHAT_TEXT.deepCut : event.error === "lost" ? CHAT_TEXT.deepLost : CHAT_TEXT.deepTime, CHAT_TEXT.status.failed);
                wait({ kind: "fast", turn, partial, outcome: "failed" });
                return;
              }
              if (event.type === "error" && event.error === "not-hidden" && reason !== undefined) return fail(reason);
              return fail(cut ? CHAT_TEXT.cut : CHAT_TEXT.errors[event.error]);
            }
          }
          if (!isCurrent(turn) || asked === undefined) return;
          reply.set({ thinkingSince: undefined });
          if (asked.length === 0) {
            const { draft, openStatus, openQuote } = latest.current.state();
            const claims = turn.proposed === undefined && draft === undefined && openStatus === undefined && !openQuote && claimsProposal(turn.text, turn.calledPropose);
            const opened = !claims && !openQuote && claimsOpened(turn.text, history.current);
            if ((claims || opened) && !turn.corrected) {
              // The model goes on one time with the truth. The result has the form of the page's own results.
              turn.corrected = true;
              const id = `claim-${history.current.length}`;
              history.current.push({ role: "assistant", content: turn.text, calls: [{ id, name: readOpenScheme.name, arguments: "{}" }] }, { role: "tool", callId: id, content: (claims ? noProposalResult : nothingOpenedResult)(latest.current.state()) });
              reply.addText("\n\n");
              next = undefined;
              continue;
            }
            keepText(turn, true);
            rest(turn, claims ? CHAT_TEXT.noProposal : opened ? CHAT_TEXT.nothingOpened : undefined, CHAT_TEXT.status.complete);
            jobs.end(turn.job, "not-confirmed");
            return;
          }
          // The Worker refuses a message with more calls, and then also each later message of the conversation.
          if (asked.length > MAX_CALLS_PER_MESSAGE) return fail(CHAT_TEXT.tooManyCalls, true);
          const message: ChatTurnMessage = { role: "assistant", content: turn.text, calls: asked };
          history.current.push(message);
          stamps.current.calls.set(message, sent);
          turn.asked = sent;
          turn.text = "";
          turn.parts = new Map(asked.map((call) => [call.id, reply.addTool(call.name, call.arguments)]));
          for (const part of turn.parts.values()) reply.setTool(part, { hidden: turn.hide });
          const step = afterReply(turn.state, asked, contextNow());
          if (step.kind === "pause") return pause(step);
          if (step.kind === "end") return;
          turn.state = step.turn;
          next = step;
        }
      } catch (error) {
        // A stale session belongs to a page that is already gone.
        if (error instanceof StaleSessionError || !isCurrent(turn)) return;
        logReply(turn, "unexpected");
        closeCalls(turn, NO_RESULT.failed);
        fail(CHAT_TEXT.unexpected);
      } finally {
        // The turn is over, and nothing above ended it, because the session ended. The composer must not stay busy.
        if (mounted.current && current.current === turn) {
          closeCalls(turn, NO_RESULT.sessionEnded);
          fail(CHAT_TEXT.sessionEnded);
        }
      }
    },
    [jobs, isCurrent, runCalls, tellScheme, contextNow, keepText, closeCalls, rest, wait, dataNow, labels, whyNot, logReply, session],
  );

  // End the turn that runs, and the turn that waits. Nothing of them comes later. A stop keeps the text so far.
  const leave = useCallback(
    (outcome?: JobOutcome) => {
      const turn = current.current;
      if (turn) {
        current.current = undefined;
        turn.controller.abort();
        jobs.end(turn.job, outcome ?? "not-confirmed");
      }
      const waits = waitingRef.current;
      if (waits) jobs.end(waits.turn.job, outcome ?? waits.outcome);
    },
    [jobs],
  );

  // A new session gives a new workspace, so an unmount covers it too.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      leave("abandoned");
      labels.clear();
      learned.current = undefined;
    };
  }, [leave, labels]);

  const stop = useCallback(() => {
    const turn = current.current;
    if (!turn) return;
    leave();
    logReply(turn, "stopped");
    keepText(turn);
    closeCalls(turn, NO_RESULT.stopped);
    rest(turn, CHAT_TEXT.stopped, CHAT_TEXT.status.stopped);
  }, [leave, keepText, closeCalls, rest, logReply]);

  const send = useCallback(
    async (text: string) => {
      if (current.current || text.trim() === "" || dataNow() === undefined) return;
      const waits = waitingRef.current;
      if (waits) {
        closeCalls(waits.turn, NO_RESULT.newMessage);
        jobs.end(waits.turn.job, waits.outcome);
      }
      setDraft("");
      setStarted(true);
      const message: ChatTurnMessage = { role: "user", content: text };
      history.current.push(message);
      homes.current.set(message, schemeNow());
      tellScheme(true);
      const reply = createReply();
      addChat(text);
      addChat(reply);
      latest.current.onStart?.();
      await run({ job: jobs.open(), reply, controller: new AbortController(), mode, state: NEW_TURN, said: text, message, text: "", parts: new Map(), store: newReadStore(), hide: false, unknown: new Set() });
    },
    [addChat, setDraft, closeCalls, tellScheme, jobs, run, mode, dataNow],
  );

  const take = useCallback(() => {
    const waits = waitingRef.current;
    if (!waits || current.current || dataNow() === undefined) return;
    // The message belongs to the scheme that was open. A second try must not change another scheme.
    if (homes.current.get(waits.turn.message) !== schemeNow()) {
      closeCalls(waits.turn, NO_RESULT.newMessage);
      jobs.end(waits.turn.job, waits.outcome);
      wait(undefined);
      waits.turn.reply.set({ note: CHAT_TEXT.schemeChanged });
      setStatus(CHAT_TEXT.schemeChanged);
      setDraft((draft) => (draft.trim() === "" ? waits.turn.said : draft));
      return;
    }
    latest.current.onStart?.();
    if (waits.kind === "pause") {
      const step = continueTurn(waits.step, contextNow());
      waits.turn.state = step.turn;
      void run(waits.turn, step);
      return;
    }
    // The model answers the same history again, so the cut text goes out of it.
    if (waits.partial) {
      history.current.pop();
      waits.turn.reply.dropText();
    }
    if (waits.kind === "fast") waits.turn.mode = "fast";
    else {
      waits.turn.job = jobs.open();
      waits.turn.state = NEW_TURN;
    }
    void run(waits.turn);
  }, [run, dataNow, contextNow, jobs, closeCalls, wait, setDraft]);

  const reset = useCallback(() => {
    leave();
    // The words of a message with no reply go back in the box, but not over a text that the person types.
    const waits = waitingRef.current;
    if (waits?.kind === "again") setDraft((draft) => (draft.trim() === "" ? waits.turn.said : draft));
    history.current = [];
    told.current = {};
    labels.clear();
    isKnown.current = true;
    unread.current.clear();
    heldForms.current.clear();
    learned.current = undefined;
    used.current.clear();
    sawRows.current = false;
    made.current.clear();
    wait(undefined);
    setBusy(false);
    setStatus("");
    setStarted(false);
    dropChat();
  }, [leave, wait, dropChat, labels, setDraft]);

  const offer = useMemo<ChatOffer | undefined>(() => waiting && { label: { pause: CHAT_TEXT.continue, fast: CHAT_TEXT.fast, again: CHAT_TEXT.again }[waiting.kind], take }, [waiting, take]);

  // whyNot also stops the audio of the microphone (slice 13 Task 25).
  // stop is absent while no turn runs, and reset is absent before the first message.
  return { busy, send, whyNot, status, offer, stop: busy ? stop : undefined, reset: started ? reset : undefined };
}
