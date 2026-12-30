import type { ToolCall } from "./tool";

// The reply stream of POST /apps/assist/api/chat. The Worker writes it with chatLine, and the browser reads it with
// chatEvents. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "One turn".
//
// Form: one JSON object on each line, in UTF-8, with the media type CHAT_STREAM_TYPE. A 200 reply has this form.
// Any other status has one JSON object { error, message }. Its error is a ChatErrorKind when the model call failed, and
// a code of the act route, such as bad_request or too_large_for_model, when the Worker refused the request.
//
// The events, in order:
// - thinking: the reply is still open, and no text is ready. It can come many times. It holds no reasoning of the model.
// - text: the next text of the reply.
// - One last event:
//   - end "complete": the whole reply came. calls has its tool calls, and it can be empty.
//   - end "cut": the platform stopped the reply early. The text so far is good, and no tool call comes. Offer Fast.
//   - error: the call failed. The text so far is not a full reply. For "time-limit", offer Fast.
//     "repeated" means that Assist stopped the reply, because the model repeated itself.

export const CHAT_STREAM_TYPE = "application/x-ndjson";

// time-limit: the platform stopped the call on time. Each other kind is a ModelErrorKind of src/worker/model.ts.
export const CHAT_ERROR_KINDS = ["time-limit", "rate-limited", "unavailable", "no-binding", "bad-reply", "bad-request", "too-large", "repeated", "failed"] as const;

export type ChatErrorKind = (typeof CHAT_ERROR_KINDS)[number];

// lost comes from chatEvents only: the stream ended with no last event, or it has a line that this file does not know.
export type ChatEvent =
  | { type: "thinking" }
  | { type: "text"; text: string }
  | { type: "end"; end: "complete"; calls: readonly ToolCall[] }
  | { type: "end"; end: "cut" }
  | { type: "error"; error: ChatErrorKind | "lost"; message: string };

// JSON writes a line end in a text as \n, so one event is always one line.
export function chatLine(event: ChatEvent): string {
  return `${JSON.stringify(event)}\n`;
}

const LOST: ChatEvent = { type: "error", error: "lost", message: "The connection to Assist ended before the end of the reply." };

function isCall(value: unknown): value is ToolCall {
  const call = value as Partial<Record<keyof ToolCall, unknown>> | null;
  return typeof call === "object" && call !== null && [call.id, call.name, call.arguments].every((field) => typeof field === "string");
}

function eventOf(line: string): ChatEvent | null {
  let value: Record<string, unknown> | null;
  try {
    value = JSON.parse(line) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  const { type, text, end, calls, error, message } = value ?? {};
  if (type === "thinking") return { type };
  if (type === "text" && typeof text === "string") return { type, text };
  if (type === "end" && end === "cut") return { type, end };
  if (type === "end" && end === "complete" && Array.isArray(calls) && calls.every(isCall)) return { type, end, calls };
  const kind = CHAT_ERROR_KINDS.find((known) => known === error);
  if (type === "error" && kind !== undefined && typeof message === "string") return { type, error: kind, message };
  return null;
}

// Read the events of a reply body. A chunk can end at any byte. The last event is always an end or an error.
// A read that fails gives lost, and that includes an abort by the caller. So check the caller's own signal first.
// When the caller stops the loop, the body is cancelled.
export async function* chatEvents(body: ReadableStream<Uint8Array> | null): AsyncGenerator<ChatEvent, void, undefined> {
  if (body !== null) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    try {
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }) as const);
        if (done) break;
        const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          const event = eventOf(line) ?? LOST;
          yield event;
          if (event.type === "end" || event.type === "error") return;
        }
      }
    } finally {
      reader.cancel().catch(() => undefined);
    }
  }
  yield LOST;
}
