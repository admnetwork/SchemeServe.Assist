import { isCalendarDate } from "../case/case-request";
import { toolDefinitions, type ToolDefinition } from "./registry";
import type { ChatState, ToolCall } from "./tool";

// The body of POST /apps/assist/api/chat: { messages, mode, tools, today, caseOpen, caseShared, hasLabels }. tools has the names of registry tools. today is the date of
// the person as YYYY-MM-DD. caseOpen is true while a case is open in the page, and caseShared while the chat can read it.
// hasLabels is true with "Hide personal data" (outgoingText in hide-request.ts). They are booleans only, and the Worker writes the text. A page of an
// older version sends none of these.
// The Worker sets the system message, the tool definitions, and the effort. So a body that has one of them is refused.

export const CHAT_MODES = ["fast", "deep"] as const;

// The most calls in one assistant message. A reply stays in the history of the page, and the Worker refuses each message of a
// conversation that holds a larger one. So useChat.ts never puts a reply with more calls in the history. It pauses a reply
// after 20 calls (MAX_CALLS_AT_ONCE in turn.ts), but the reply goes into the history with all its calls.
export const MAX_CALLS_PER_MESSAGE = 200;

export type ChatMode = (typeof CHAT_MODES)[number];

// calls are the tool calls of an earlier reply. A tool message has the result of the call with the id callId.
// The caller leaves out an assistant message with no text and no calls. It comes from a Stop, a cut, or an error before
// the first text. Two user messages in sequence are accepted.
// endedEarly is a mark of the page only: the reply stopped before its end. outgoingText takes it out, and the Worker refuses it.
export type ChatTurnMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; calls?: readonly ToolCall[]; endedEarly?: true }
  | { role: "tool"; callId: string; content: string };

// The facts of the open case that go with each request. They hold no data of the case, because the person can have "Open case" off.
export type CaseFacts = { caseOpen?: boolean; caseShared?: boolean };

export const caseFacts = ({ openCase, shares }: ChatState): Required<CaseFacts> => ({ caseOpen: openCase !== undefined, caseShared: openCase !== undefined && shares !== undefined && shares.case !== 0 });

export type ChatRequestBody = { messages: readonly ChatTurnMessage[]; mode: ChatMode; tools: readonly string[]; today?: string; hasLabels?: boolean } & CaseFacts;

export type ReadChatRequest =
  | { ok: true; request: { messages: ChatTurnMessage[]; mode: ChatMode; tools: ToolDefinition[]; today?: string; hasLabels?: boolean } & CaseFacts }
  | { ok: false; message: string };

type Fields = Record<string, unknown>;

// An object with no other key than keys. A key that is absent fails the check of its value.
function hasOnly(value: unknown, keys: readonly string[]): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
}

const isFilled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

function isJsonObject(text: unknown): boolean {
  if (typeof text !== "string") return false;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

// The name can be one that the registry does not have: the browser refused that call, and the history still holds it.
function isCall(value: unknown): value is ToolCall {
  return hasOnly(value, ["id", "name", "arguments"]) && isFilled(value.id) && isFilled(value.name) && isJsonObject(value.arguments);
}

// Read the messages, or give a text that says what is wrong. The text names a position and never holds a value.
// The results of the calls of an assistant message come directly after it, in any order, one for each call.
function readMessages(value: unknown): ChatTurnMessage[] | string {
  if (!Array.isArray(value) || value.length === 0) return "messages must be a list that is not empty.";
  const messages: ChatTurnMessage[] = [];
  // The ids of the calls of the last assistant message that has calls, and the ids that have a result.
  let asked = new Set<string>();
  let answered = new Set<string>();
  for (const [index, item] of value.entries()) {
    const at = `Message ${index + 1}`;
    const role: unknown = (item as Fields | null)?.role;
    if (role === "tool") {
      if (!hasOnly(item, ["role", "callId", "content"]) || typeof item.content !== "string") return `${at} must hold only role, callId, and content.`;
      const { callId, content } = item;
      if (typeof callId !== "string" || !asked.has(callId) || answered.has(callId)) return `${at} must answer one call of the assistant message before it.`;
      answered.add(callId);
      messages.push({ role, callId, content });
      continue;
    }
    if (answered.size < asked.size) return `${at} comes before the result of each call.`;
    if (role === "user") {
      if (!hasOnly(item, ["role", "content"]) || !isFilled(item.content)) return `${at} must hold only role and content, with text that is not empty.`;
      messages.push({ role, content: item.content });
    } else if (role === "assistant") {
      if (!hasOnly(item, ["role", "content", "calls"]) || typeof item.content !== "string") return `${at} must hold only role, content, and calls.`;
      const { content, calls } = item;
      if (calls === undefined) {
        if (!isFilled(content)) return `${at} must have text or calls.`;
        messages.push({ role, content });
        continue;
      }
      if (Array.isArray(calls) && calls.length > MAX_CALLS_PER_MESSAGE) return `${at} can have at most ${MAX_CALLS_PER_MESSAGE} calls.`;
      if (!Array.isArray(calls) || calls.length === 0 || !calls.every(isCall)) return `${at} has a call that is not in the expected form.`;
      asked = new Set(calls.map((call) => call.id));
      answered = new Set();
      if (asked.size !== calls.length) return `${at} has two calls with the same id.`;
      messages.push({ role, content, calls });
    } else {
      return `${at} must have the role user, assistant, or tool.`;
    }
  }
  if (answered.size < asked.size) return "The last assistant message has a call with no result.";
  if (messages.at(-1)?.role === "assistant") return "The last message must have the role user or tool.";
  return messages;
}

const isFact = (value: unknown): value is boolean | undefined => value === undefined || typeof value === "boolean";

// Read a body strictly.
export function readChatRequest(value: unknown): ReadChatRequest {
  const refuse = (message: string): ReadChatRequest => ({ ok: false, message });
  if (!hasOnly(value, ["messages", "mode", "tools", "today", "caseOpen", "caseShared", "hasLabels"])) return refuse("The request body can hold only messages, mode, tools, today, caseOpen, caseShared, and hasLabels.");
  const mode = CHAT_MODES.find((known) => known === value.mode);
  if (mode === undefined) return refuse("mode must be fast or deep.");
  const { today, caseOpen, caseShared, hasLabels } = value;
  if (today !== undefined && !isCalendarDate(today)) return refuse("today must be a date as YYYY-MM-DD.");
  if (!isFact(caseOpen) || !isFact(caseShared) || !isFact(hasLabels)) return refuse("caseOpen, caseShared, and hasLabels must be true or false.");
  const read = toolDefinitions(value.tools);
  if (!read.ok) return refuse("tools must be a list of different tool names that Assist has.");
  const messages = readMessages(value.messages);
  if (typeof messages === "string") return refuse(messages);
  return { ok: true, request: { messages, mode, tools: read.tools, ...(today === undefined ? {} : { today }), ...(caseOpen === undefined ? {} : { caseOpen }), ...(caseShared === undefined ? {} : { caseShared }), ...(hasLabels === undefined ? {} : { hasLabels }) } };
}
