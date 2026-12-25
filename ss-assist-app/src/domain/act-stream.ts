import { USAGE_EVENT_HEADER } from "./usage/job-context";

// The streamed form of a reply of POST /apps/assist/api/act (slice 11 Task 36). A model call can take more than 5 minutes. A
// silent connection of that time can break, and the fetch of Node stops after 300 s with no headers. So the Worker sends a line
// at once, and then a line in each silence.
//
// The browser asks for this form with ACT_ACCEPT. A page from before this form does not ask, and it gets one JSON reply. A Worker
// from before this form ignores the header, and wholeActReply gives its JSON reply unchanged.
//
// Form: one JSON object on each line, in UTF-8, with the media type ACT_STREAM_TYPE, as for the chat (chat/stream.ts).
// - working: the reply is still open. It can come many times. With a phase, it tells what the model
//   does now (slice 11 Task 38). It never tells the text of the reasoning or of the reply, or how long it is.
//   With no phase, nothing is known of the model. A page from before the phase ignores it.
// - result: the last line. It is the envelope of the reply: its status, its body, and the id of its usage event.
// A refusal before the model call is a normal reply with its own status.

export const ACT_ROUTE = "/apps/assist/api/act";
export const ACT_STREAM_TYPE = "application/x-ndjson";
export const ACT_ACCEPT = `${ACT_STREAM_TYPE}, application/json`;

export type ActEnvelope = { status: number; body: unknown; usageEvent?: string };

export const ACT_WORKING_LINE = `${JSON.stringify({ type: "working" })}\n`;

// The phases of a call, in order. waiting: the call went out, and no part came yet. thinking: a part with reasoning came just now.
// writing: a part of the reply came just now.
export const MODEL_PHASES = ["waiting", "thinking", "writing"] as const;
export type ModelPhase = (typeof MODEL_PHASES)[number];

export const actPhaseLine = (phase: ModelPhase): string => `${JSON.stringify({ type: "working", phase })}\n`;

export const actResultLine = ({ status, body, usageEvent }: ActEnvelope): string => `${JSON.stringify({ type: "result", status, body, usageEvent })}\n`;

export const wantsActStream = (accept: string | null): boolean => accept !== null && accept.includes(ACT_STREAM_TYPE);

// The envelope of a line, or the phase or "working" of a working line, or null for a line that this file does not know.
function readLine(line: string): ActEnvelope | ModelPhase | "working" | null {
  let value: Record<string, unknown> | null;
  try {
    value = JSON.parse(line) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  const { type, phase, status, body, usageEvent } = value ?? {};
  if (type === "working") return MODEL_PHASES.find((known) => known === phase) ?? type;
  if (type !== "result" || typeof status !== "number" || body === undefined) return null;
  return typeof usageEvent === "string" ? { status, body, usageEvent } : { status, body };
}

// As a fetch that failed, so each caller shows it as a connection that broke, and never as an empty result.
const endedEarly = () => new TypeError("The connection to Assist ended before the result.");

async function envelopeOf(stream: ReadableStream<Uint8Array> | null, onLine?: (phase?: ModelPhase) => void): Promise<ActEnvelope> {
  const reader = stream?.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const chunk = await reader?.read();
      if (chunk === undefined || chunk.done) break;
      const lines = (rest + decoder.decode(chunk.value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const read = readLine(line);
        if (read === null) throw endedEarly();
        if (typeof read === "object") return read;
        onLine?.(read === "working" ? undefined : read);
      }
    }
  } finally {
    reader?.cancel().catch(() => undefined);
  }
  throw endedEarly();
}

// The reply with the status and the body of the envelope, after the whole stream came. A reply of the old form comes back
// unchanged. onLine hears of each working line, with its phase when it has one. It fails when the stream ends with no envelope. A read that fails, such as an abort, gives its own error.
export async function wholeActReply(response: Response, onLine?: (phase?: ModelPhase) => void): Promise<Response> {
  if (!(response.headers.get("Content-Type") ?? "").startsWith(ACT_STREAM_TYPE)) return response;
  const { status, body, usageEvent } = await envelopeOf(response.body, onLine);
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "application/json");
  if (usageEvent !== undefined) headers.set(USAGE_EVENT_HEADER, usageEvent);
  return new Response(JSON.stringify(body), { status, headers });
}
