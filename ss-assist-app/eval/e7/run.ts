import { afterReply, NEW_TURN, type TurnState } from "../../src/domain/chat/turn";
import { CHAT_TOOLS, runCall } from "../../src/domain/chat/registry";
import { caseFacts, type ChatMode, type ChatTurnMessage } from "../../src/domain/chat/request";
import type { ChatPorts, ChatState } from "../../src/domain/chat/tool";
import { claimsProposal, noProposalResult } from "../../src/domain/chat/proposal-claim";
import { conversationOf } from "../../src/domain/chat/said";
import { sendChat } from "../../src/ui/chat/send-chat";
import { CHAT_SYSTEM_TEXT } from "../../src/worker/prompts/chat";
import { openSchemeMessages } from "../../src/domain/chat/tools/scheme";
import { NO_VERSION } from "../../src/domain/chat/tools/common";
import { E7_CASES, type E7Case } from "./cases";
import { BY_HAND, OPEN_CASE, ports, STATE } from "./scheme";

// The runner of E7. It uses the chat route, the tools, and the turn rules of the product, with the made-up reads of scheme.ts.

export type E7Result = { id: string; mode: ChatMode; run: number; text: string; tools: string[]; modelCalls: number; seconds: number; error?: string; checks: { name: string; ok: boolean }[] };

// One turn of the chat. messages has the conversation so far, and the function adds to it. state is the state of the page.
// until ends the turn after a round of calls, for a run that needs no last words.
export type ChatTurn = Readonly<{ messages: ChatTurnMessage[]; state: ChatState; ports: ChatPorts; mode: ChatMode; base: string; today?: string; until?: () => boolean; request?: (url: string, init: RequestInit) => Promise<Response> }>;
// The date of a run is fixed, so that each run measures the same request.
const TODAY = "2026-12-24";
export type TurnResult = { text: string; tools: string[]; modelCalls: number; error?: string };

export async function runTurn({ messages, state, ports, mode, base, today = TODAY, until, request = (url, init) => fetch(url, init) }: ChatTurn): Promise<TurnResult> {
  const send = (_: unknown, init?: RequestInit) => request(`${base}/chat`, { method: "POST", body: init?.body, headers: { "content-type": "application/json", origin: base } });
  const { said, replied } = conversationOf(messages);
  const tools: string[] = [];
  let all = "";
  let turn: TurnState = NEW_TURN;
  let modelCalls = 0;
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
      if (opened) scheme = next;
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
  const done = (error?: string): TurnResult => ({ text: all, tools, modelCalls, ...(error ? { error } : {}) });
  for (;;) {
    let text = "";
    let calls: readonly { id: string; name: string; arguments: string }[] = [];
    modelCalls += 1;
    for await (const event of sendChat(send as never, { messages, mode, tools: CHAT_TOOLS.map(({ name }) => name), today, ...facts }, new AbortController().signal, { data: "real" })) {
      if (event.type === "text") text += event.text;
      else if (event.type === "error") return done(event.error);
      else if (event.type === "end") {
        if (event.end === "cut") return done("cut");
        calls = event.calls;
      }
    }
    if (calls.length === 0 && !corrected && proposed === undefined && state.draft === undefined && claimsProposal(text, called)) {
      // As in useChat.ts: the model goes on one time with the truth.
      corrected = true;
      all += `${all === "" ? "" : "\n\n"}${text}`;
      const id = `claim-${messages.length}`;
      messages.push({ role: "assistant", content: text, calls: [{ id, name: "read_open_scheme", arguments: "{}" }] }, { role: "tool", callId: id, content: noProposalResult(state) });
      tools.push("claim of a proposal: Assist told the model that none is open");
      continue;
    }
    if (text.trim() !== "") all += `${all === "" ? "" : "\n\n"}${text}`;
    messages.push({ role: "assistant", content: text, ...(calls.length > 0 ? { calls } : {}) });
    const step = afterReply(turn, calls, { schemeId: scheme?.schemeId, version: scheme?.version, writes: 0 });
    if (step.kind === "end") return done();
    if (step.kind === "pause") return done(`pause: ${step.reason}`);
    turn = step.turn;
    for (const call of step.calls) {
      if (call.name === "propose_scheme_change" || call.name === "propose_status_change") called = true;
      const outcome = await runCall(call, { ...state, scheme, said, replied, proposed }, { ...ports, views });
      tools.push(`${call.name} ${call.arguments}: ${outcome.line}`);
      messages.push({ role: "tool", callId: call.id, content: outcome.text });
    }
    for (const call of step.rest) messages.push({ role: "tool", callId: call.id, content: "The call did not run." });
    if (until?.()) return done();
  }
}

export async function runCase({ id, says, before = [], draft, proposals, open, checks }: E7Case, mode: ChatMode, run: number, base: string): Promise<E7Result> {
  const started = Date.now();
  const messages: ChatTurnMessage[] = [...before, ...openSchemeMessages({ ...STATE, proposals }, "page-0", false), { role: "user", content: says }];
  const page = { ...STATE, draft, proposals, ...(open === "case" ? { openCase: OPEN_CASE } : {}), ...(open === "submission" ? { submission: BY_HAND } : {}) };
  const words: string[] = [];
  let answered: string | undefined;
  const { text, tools, modelCalls, error } = await runTurn({ messages, state: page, ports: ports((sent, question) => {
    words.push(...sent);
    answered = question;
  }), mode, base });
  return {
    id, mode, run, text, tools, modelCalls, seconds: Math.round((Date.now() - started) / 1000), ...(error ? { error } : {}),
    checks: checks.map(({ name, ok }) => ({ name, ok: !error && ok({ text, tools, words, answered }) })),
  };
}

export const promptText = (): string => `${CHAT_SYSTEM_TEXT}\n---\n${NO_VERSION("rules")}`;
export { E7_CASES };
