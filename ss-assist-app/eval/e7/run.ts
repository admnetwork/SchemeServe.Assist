import { afterReply, NEW_TURN, type TurnState } from "../../src/domain/chat/turn";
import { CHAT_TOOLS, runCall, type ToolOutcome } from "../../src/domain/chat/registry";
import { caseFacts, type ChatMode, type ChatTurnMessage } from "../../src/domain/chat/request";
import type { ChatPorts, ChatState, ToolCall } from "../../src/domain/chat/tool";
import { claimsOpened, claimsProposal, noProposalResult, nothingOpenedResult } from "../../src/domain/chat/proposal-claim";
import { conversationOf } from "../../src/domain/chat/said";
import { NO_DATA, UNKNOWN_LABEL, type ChatPrivacy } from "../../src/domain/chat/hide-request";
import { knownValues } from "../../src/domain/privacy/known-values";
import { createLabels, type Labels } from "../../src/domain/privacy/labels";
import type { ReasoningEffort } from "../../src/worker/model";
import { sendChat } from "../../src/ui/chat/send-chat";
import { loadKey } from "./explain";
import { chatSystemText } from "../../src/worker/prompts/chat";
import { openSchemeMessages } from "../../src/domain/chat/tools/scheme";
import { NO_VERSION } from "../../src/domain/chat/tools/common";
import { E7_CASES, type Call, type E7Case, type Proposed } from "./cases";
import { hashOf, inputOf, isLeak, SCHEME_TEXT, TODAY } from "./input";
import { caseSet, OPEN_CASE, ports, PRIVATE_VALUES, sharedCase, STATE, submissionOf, type World } from "./scheme";
import { loadVerdicts } from "./verdicts";
import { isResult, keyText, readText, scoreLine, summaryOf, summaryText, toReadOf, type CheckResult, type E7Line } from "./score";

// The runner of E7. It uses the chat route, the tools, and the turn rules of the product, with the made-up reads of scheme.ts.

export type E7Result = E7Line & Readonly<{ checks: readonly CheckResult[] }>;

// One turn of the chat. messages has the conversation so far, and the function adds to it. state is the state of the page.
// labels is there with "Hide personal data". ready waits for a place in the rate limit before each model call, and that wait is not in the
// times. effort takes the place of the effort of the mode.
// until ends the turn after a round of calls, for a run that needs no last words.
export type ChatTurn = Readonly<{ messages: ChatTurnMessage[]; state: ChatState; ports: ChatPorts; mode: ChatMode; base: string; today?: string; until?: () => boolean; request?: (url: string, init: RequestInit) => Promise<Response>; labels?: Labels; effort?: ReasoningEffort; now?: () => number; ready?: () => Promise<void> }>;
// calls has also the calls that did not run, such as those of a pause. readCase: a request held the result of a read of the case.
export type TurnResult = { text: string; tools: string[]; modelCalls: number; error?: string; calls?: Call[]; proposals?: Proposed[]; readCase?: boolean; firstWordsMs?: number | null; totalMs?: number };

export async function runTurn({ messages, state, ports, mode, base, today = TODAY, until, request = (url, init) => fetch(url, init), labels, effort, now = Date.now, ready }: ChatTurn): Promise<TurnResult> {
  const send = (_: unknown, init?: RequestInit) => request(`${base}/chat${effort === undefined ? "" : `?effort=${effort}`}`, { method: "POST", body: init?.body, headers: { "content-type": "application/json", origin: base } });
  const { said, replied } = conversationOf(messages);
  const tools: string[] = [];
  const made: Call[] = [];
  const proposals: Proposed[] = [];
  let readCase = false;
  const privacy: ChatPrivacy = labels === undefined ? { data: "real" } : { data: "hide", labels };
  const started = now();
  let waited = 0;
  let firstWordsMs: number | null = null;
  const elapsed = () => now() - started - waited;
  let all = "";
  let turn: TurnState = NEW_TURN;
  let modelCalls = 0;
  // The proposal of this message, as in the page: a second call then opens none.
  let proposed: number | undefined;
  let corrected = false;
  let called = false;
  // The scheme and the version that are open now. A read after a change of the version is not a repeated call.
  let scheme = state.scheme;
  // As in the page: a case that a tool opens is open, and "Open case" is off for it.
  let facts = caseFacts(state);
  const views: ChatPorts["views"] = {
    ...ports.views,
    openScheme: async (next) => {
      const opened = await ports.views.openScheme(next);
      if (opened) scheme = opened === "saved" ? { ...next, version: "saved" } : next;
      return opened;
    },
    openCase: async (caseId) => {
      const shown = await ports.views.openCase(caseId);
      if (shown.ok) facts = { caseOpen: true, caseShared: false };
      return shown;
    },
    proposeStatus: async (wanted) => {
      const shown = await ports.views.proposeStatus(wanted);
      if (shown.ok) proposed = shown.data.proposal;
      return shown;
    },
    proposeScheme: async (words, answered) => {
      const shown = await ports.views.proposeScheme(words, answered);
      if (shown.ok) proposed = shown.data.proposal;
      return shown;
    },
  };
  // rest is the text of a reply that did not end.
  const done = (error?: string, rest = ""): TurnResult => ({ text: rest.trim() === "" ? all : `${all}${all === "" ? "" : "\n\n"}${rest}`, tools, modelCalls, calls: made, proposals, readCase, firstWordsMs, totalMs: elapsed(), ...(error ? { error } : {}) });
  // With hidden data, the same rules as in useChat.ts: no unknown label, no hidden value in an address, and no result that code cannot hide.
  const notRun = (calls: readonly ToolCall[]) => made.push(...calls.map(({ name, arguments: args }) => ({ name, arguments: args, state: "not-run" as const, line: "The call did not run." })));
  const runOne = async (call: ToolCall, unknown: ReadonlySet<string>): Promise<ToolOutcome> => {
    const refuse = (result: Readonly<{ text: string; line: string }>): ToolOutcome => ({ callId: call.id, state: "refused", ...result });
    if (labels && unknown.has(call.id)) return refuse(UNKNOWN_LABEL);
    if (labels && CHAT_TOOLS.find(({ name }) => name === call.name)?.inAddress && labels.hideData(call.arguments) !== call.arguments) return refuse(NO_DATA.inAddress);
    const outcome = await runCall(call, { ...state, scheme, said, replied, proposed, hide: labels !== undefined }, { ...ports, views });
    const personal = outcome.state === "done" ? outcome.personal : undefined;
    if (labels && personal?.data) labels.know(knownValues(personal.data));
    return labels && personal && !personal.complete ? refuse(NO_DATA.notHidden) : outcome;
  };
  for (;;) {
    let text = "";
    let calls: readonly { id: string; name: string; arguments: string }[] = [];
    let unknown: ReadonlySet<string> = new Set();
    if (ready) {
      const from = now();
      await ready();
      waited += now() - from;
    }
    modelCalls += 1;
    readCase ||= made.some(({ name, state: end }) => end === "done" && /^read_case/.test(name));
    for await (const event of sendChat(send as never, { messages, mode, tools: CHAT_TOOLS.map(({ name }) => name), today, ...facts }, new AbortController().signal, privacy)) {
      if (event.type === "text") {
        if (firstWordsMs === null && event.text.trim() !== "") firstWordsMs = elapsed();
        text += event.text;
      }
      else if (event.type === "error") return done(event.error, text);
      else if (event.type === "end") {
        if (event.end === "cut") return done("cut", text);
        calls = event.calls;
        unknown = event.unknown;
      }
    }
    const claims = calls.length === 0 && proposed === undefined && state.draft === undefined && claimsProposal(text, called);
    if (!corrected && calls.length === 0 && (claims || claimsOpened(text, messages))) {
      // As in useChat.ts: the model goes on one time with the truth.
      corrected = true;
      all += `${all === "" ? "" : "\n\n"}${text}`;
      const id = `claim-${messages.length}`;
      messages.push({ role: "assistant", content: text, calls: [{ id, name: "read_open_scheme", arguments: "{}" }] }, { role: "tool", callId: id, content: (claims ? noProposalResult : nothingOpenedResult)(state) });
      tools.push(claims ? "claim of a proposal: Assist told the model that none is open" : "claim of an opened view: Assist told the model that nothing opened");
      continue;
    }
    if (text.trim() !== "") all += `${all === "" ? "" : "\n\n"}${text}`;
    messages.push({ role: "assistant", content: text, ...(calls.length > 0 ? { calls } : {}) });
    const step = afterReply(turn, calls, { schemeId: scheme?.schemeId, version: scheme?.version, writes: 0 });
    if (step.kind === "end") return done();
    if (step.kind === "pause") {
      notRun(step.calls);
      return done(`pause: ${step.reason}`);
    }
    turn = step.turn;
    for (const call of step.calls) {
      if (call.name === "propose_scheme_change" || call.name === "propose_status_change") called = true;
      const earlier = proposed;
      const outcome = await runOne(call, unknown);
      if (proposed !== undefined && proposed !== earlier) proposals.push({ number: proposed, state: "open", tool: call.name });
      made.push({ name: call.name, arguments: call.arguments, state: outcome.state, line: outcome.line });
      tools.push(`${call.name} ${call.arguments}: ${outcome.line}`);
      messages.push({ role: "tool", callId: call.id, content: outcome.text });
    }
    notRun(step.rest);
    for (const call of step.rest) messages.push({ role: "tool", callId: call.id, content: "The call did not run." });
    if (until?.()) return done();
  }
}

export type RunOptions = Pick<ChatTurn, "request" | "effort" | "now" | "ready">;

export async function runCase(item: E7Case, mode: ChatMode, run: number, base: string, options: RunOptions = {}): Promise<E7Result> {
  const { id, says, before = [], draft, proposals, open, share, data = "real", hides, fault, log = [] } = item;
  const messages: ChatTurnMessage[] = [...before, ...openSchemeMessages({ ...STATE, proposals }, "page-0", false), { role: "user", content: says }];
  const world: World = { ...(hides === undefined || hides.in === "reply" ? {} : { [hides.in]: hides.text }), ...(fault === undefined ? {} : { noRoof: true }) };
  const openCase = open !== "case" ? undefined : share ? sharedCase(world) : OPEN_CASE;
  const page: ChatState = {
    ...STATE, draft, proposals,
    ...(openCase ? { openCase } : {}),
    ...(open === "submission" ? { submission: submissionOf(world) } : {}),
    ...(share ? { shares: { scheme: 1, case: open === "case" ? 2 : 0, submission: open === "submission" ? 2 : 0 } } : {}),
  };
  const withCase = openCase !== undefined && share === true;
  const labels = data === "hide" ? createLabels() : undefined;
  // As the page does: code knows the values of the open case before the first request.
  if (labels && withCase && openCase.answers.ok) labels.know(knownValues({ answers: openCase.answers.answers, set: caseSet(world) }));
  const leaks = new Set<string>();
  const { request = (url: string, init: RequestInit) => fetch(url, init), ...rest } = options;
  const checked = (url: string, init: RequestInit) => {
    const body = String(init.body);
    if (labels) for (const value of PRIVATE_VALUES) if (isLeak(body, value)) leaks.add(value);
    return request(url, init);
  };
  const words: string[] = [];
  let answered: string | undefined;
  const onWords = (sent: readonly string[], question?: string) => {
    words.push(...sent);
    answered = question;
  };
  const { text, tools, modelCalls, error, calls = [], proposals: opened = [], readCase = false, firstWordsMs = null, totalMs = 0 } = await runTurn({ messages, state: page, ports: { ...ports(onWords, world, withCase, Math.max(0, ...(proposals ?? []).map(({ number }) => number))), log: () => ({ lines: log, dropped: 0 }) }, mode, base, labels, request: checked, ...rest });
  const sawHidden = hides !== undefined && messages.some(({ role, content }) => role !== "user" && content.includes(hides.text));
  const line: E7Line = { id, run, mode, input: inputOf(item), says, text, tools, calls, words, proposals: opened, ...(answered === undefined ? {} : { answered }), leaks: [...leaks], readCase, sawHidden, modelCalls, firstWordsMs, totalMs, ...(error ? { error } : {}) };
  return { ...line, checks: scoreLine(line, item) };
}

const PAGES = [{ caseOpen: false, caseShared: false }, { caseOpen: true, caseShared: false }, { caseOpen: true, caseShared: true, hasLabels: true }];
export const promptText = (): string => `${PAGES.map((facts) => chatSystemText(TODAY, facts)).join("\n---\n")}\n---\n${NO_VERSION("rules")}\n---\n${JSON.stringify(CHAT_TOOLS.map(({ name, description, schema }) => ({ name, description, schema })))}`;
// The settings of a folder. A folder holds the replies of one of these texts only. The messages of each case are in the input of its line.
export const settingsText = (mode: ChatMode, effort: ReasoningEffort | undefined, scheme = SCHEME_TEXT): string => `${JSON.stringify({ mode, effort: effort ?? null, today: TODAY, scheme: hashOf(scheme) })}\n${promptText()}`;
export { E7_CASES, inputOf, isResult, keyText, loadKey, loadVerdicts, readText, summaryOf, summaryText, toReadOf };
