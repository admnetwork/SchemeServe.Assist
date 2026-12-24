import { afterReply, NEW_TURN, type TurnState } from "../../src/domain/chat/turn";
import { CHAT_TOOLS, runCall } from "../../src/domain/chat/registry";
import type { ChatMode, ChatTurnMessage } from "../../src/domain/chat/request";
import { sendChat } from "../../src/ui/chat/send-chat";
import { CHAT_SYSTEM_TEXT } from "../../src/worker/prompts/chat";
import { openSchemeMessages } from "../../src/domain/chat/tools/scheme";
import { NO_VERSION } from "../../src/domain/chat/tools/common";
import { E7_CASES, type E7Case } from "./cases";
import { ports, STATE } from "./scheme";

// The runner of E7. It uses the chat route, the tools, and the turn rules of the product, with the made-up reads of scheme.ts.

export type E7Result = { id: string; mode: ChatMode; run: number; text: string; tools: string[]; modelCalls: number; seconds: number; error?: string; checks: { name: string; ok: boolean }[] };

export async function runCase({ id, says, checks }: E7Case, mode: ChatMode, run: number, base: string): Promise<E7Result> {
  const started = Date.now();
  const messages: ChatTurnMessage[] = [...openSchemeMessages(STATE, "page-0", false), { role: "user", content: says }];
  const send = (_: unknown, init?: RequestInit) => fetch(`${base}/chat`, { method: "POST", body: init?.body, headers: { "content-type": "application/json", origin: base } });
  const read = ports();
  const tools: string[] = [];
  let all = "";
  let turn: TurnState = NEW_TURN;
  let modelCalls = 0;
  const done = (error?: string): E7Result => ({
    id, mode, run, text: all, tools, modelCalls, seconds: Math.round((Date.now() - started) / 1000), ...(error ? { error } : {}),
    checks: checks.map(({ name, ok }) => ({ name, ok: !error && ok({ text: all, tools }) })),
  });
  for (;;) {
    let text = "";
    let calls: readonly { id: string; name: string; arguments: string }[] = [];
    modelCalls += 1;
    for await (const event of sendChat(send as never, { messages, mode, tools: CHAT_TOOLS.map(({ name }) => name) }, new AbortController().signal, { data: "real" })) {
      if (event.type === "text") text += event.text;
      else if (event.type === "error") return done(event.error);
      else if (event.type === "end") {
        if (event.end === "cut") return done("cut");
        calls = event.calls;
      }
    }
    if (text.trim() !== "") all += `${all === "" ? "" : "\n\n"}${text}`;
    messages.push({ role: "assistant", content: text, ...(calls.length > 0 ? { calls } : {}) });
    const step = afterReply(turn, calls, { schemeId: STATE.scheme?.schemeId, version: "saved", writes: 0 });
    if (step.kind === "end") return done();
    if (step.kind === "pause") return done(`pause: ${step.reason}`);
    turn = step.turn;
    for (const call of step.calls) {
      const outcome = await runCall(call, STATE, read);
      tools.push(`${call.name} ${call.arguments}: ${outcome.line}`);
      messages.push({ role: "tool", callId: call.id, content: outcome.text });
    }
    for (const call of step.rest) messages.push({ role: "tool", callId: call.id, content: "The call did not run." });
  }
}

export const promptText = (): string => `${CHAT_SYSTEM_TEXT}\n---\n${NO_VERSION("rules")}`;
export { E7_CASES };
