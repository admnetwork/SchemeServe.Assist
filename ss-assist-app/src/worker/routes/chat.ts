// POST /apps/assist/api/chat (slice 13 Task 7). One request makes one model call, and the reply streams to the browser.
// The browser runs the loop and the tools. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "One turn".
// The request is in src/domain/chat/request.ts, and the stream is in src/domain/chat/stream.ts.
// The route logs no text of the conversation and no text of the platform. It stores nothing.
//
// Statuses: 405, 403, 415, 400, and 413 as in act.ts. The route waits until the platform accepts the call. So a failure
// before that point has the status of modelErrorStatus, or 504 for a time limit. After it, the status is 200, and a
// failure is the last event of the stream. The status is 499 when the browser left before the platform accepted the call.
// Only the usage event shows it.
// 429 too-many-requests: the user is over CHAT_RATE_LIMIT. 429 rate-limited: the platform is busy. 503: the binding of the
// limit is absent or fails. Local dev mode has no verified user, so it has no limit.
// The entry (index.ts) gives 404 when the chat is off in this environment.
//
// When the browser leaves:
// - request.signal aborts, and the route stops the model call. The compatibility date is before 2026-11-17, so
//   wrangler.api.toml sets the flag enable_request_signal. Sources, read on 2026-12-24:
//   https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-requestsignal-for-incoming-requests
//   https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/#request-cancellation
//   The second page says that the cancellation "can continue down that chain", from the UI Worker to this Worker.
// - The docs do not say that the platform cancels a JavaScript stream then. Local workerd 1.20261023.1 does (measured on
//   2026-12-24), and the route then stops the call too. Before the platform accepts the call, only the signal can stop it.
// - A write never waits for the browser. So with no sign at all, the call ends at its own end, and nothing holds it.
// The entry (index.ts) keeps the Worker alive for done with ctx.waitUntil.

import { readChatRequest, type ChatMode } from "../../domain/chat/request";
import { chatLine, type ChatErrorKind, type ChatEvent } from "../../domain/chat/stream";
import { isEnvironmentName } from "../../domain/environments";
import { originAllowed, type AccessAllowed, type AccessEnv } from "../access";
import { ModelError, type ChatEnd, type ChatRequest, type Model, type ReasoningEffort } from "../model";
import { chatSystemText } from "../prompts/chat";
import { checkLimit, type RateLimiter } from "../rate-limit";
import type { RouteObserver } from "../usage/collector";
import { BYTES_PER_TOKEN, isJson, MAX_BODY_BYTES, MODEL_WINDOW_TOKENS, modelErrorStatus, readLimited, type ActResult } from "./act";

// The effort of each mode. high for Fast stands until the E7 run of slice 13 Task 19. Nic then picks high or low.
export const CHAT_EFFORTS: Readonly<Record<ChatMode, ReasoningEffort>> = { fast: "high", deep: "max" };

// The shortest time between two thinking events for the reasoning of the model. A hard question at max can think for
// almost 3 minutes before its first text (the probe of slice 13 Task 5).
export const THINKING_MS = 5_000;

// The time with nothing sent after which the route sends a thinking event to keep the connection busy. The HTML standard
// advises a line "every 15 seconds or so", because some proxies drop a silent connection after a short time.
// Source, read on 2026-12-24: https://html.spec.whatwg.org/multipage/server-sent-events.html#authoring-notes
export const SILENCE_MS = 15_000;

export type ChatLimitEnv = { CHAT_RATE_LIMIT?: RateLimiter };

// done gives the bytes of the whole stream when the model call ended. It never fails, also when the browser left.
export type ChatStream = { status: 200; stream: ReadableStream<Uint8Array>; done: Promise<number> };

const TIME_LIMIT_TEXT = "The model reached its time limit before the end of the reply.";

function refuse(status: number, error: string, message: string): ActResult {
  return { status, body: { error, message } };
}

// Log the kind and the numbers of a failure. A ModelError holds no platform text, and its message is a fixed sentence.
function failureOf(caught: unknown): { status: number; error: ChatErrorKind; message: string } {
  const failure = caught instanceof ModelError ? caught : new ModelError("failed");
  const error = failure.timedOut ? "time-limit" : failure.kind;
  const { status, code } = failure;
  // JSON leaves out a number that is not there.
  console.warn(JSON.stringify({ event: "chat.model_error", kind: error, status, code }));
  return { status: failure.timedOut ? 504 : modelErrorStatus(failure.kind), error, message: failure.timedOut ? TIME_LIMIT_TEXT : failure.message };
}

export async function chat(request: Request, env: AccessEnv & ChatLimitEnv, access: AccessAllowed | "local", model: Model, observer?: RouteObserver): Promise<ActResult | ChatStream> {
  if (request.method !== "POST") return refuse(405, "method_not_allowed", "Use POST.");
  if (!originAllowed(request, new URL(request.url), env, access === "local")) return refuse(403, "forbidden_origin", "The request must come from the Assist page.");
  if (!isJson(request)) return refuse(415, "unsupported_media_type", "The request must be application/json.");
  if (access !== "local") {
    if (!isEnvironmentName(access.environment)) return refuse(500, "unknown_environment", "The Worker environment is not known.");
    if (access.accountId === null) return refuse(403, "no_account", "Your SchemeServe session has no account id.");
    // Before the read of the body, so that a user over the limit costs no work.
    const limit = await checkLimit(env.CHAT_RATE_LIMIT, access);
    if (limit === "unavailable") return refuse(503, "limit_unavailable", "Assist could not check the limit of the chat requests.");
    if (limit === "over") return refuse(429, "too-many-requests", "Too many chat requests in one minute.");
  }

  // The limit of the act route. A body over it is refused, and nothing is cut.
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  const raw = Number.isFinite(declared) && declared <= MAX_BODY_BYTES ? await readLimited(request, MAX_BODY_BYTES) : null;
  if (raw === null) return refuse(413, "too_large", "The conversation is too large to send. Remove a source, or start a new conversation.");
  observer?.measure({ requestBytes: raw.bytes });
  let body: unknown;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return refuse(400, "bad_request", "The request body must be JSON.");
  }
  const read = readChatRequest(body);
  if (!read.ok) return refuse(400, "bad_request", read.message);

  const { messages, mode, tools, today, caseOpen, caseShared, hasLabels = true } = read.request;
  // A page of an older version does not say if the request has labels, so the text on labels goes too.
  const call: ChatRequest = { task: "chat", messages: [{ role: "system", content: chatSystemText(today, { caseOpen, caseShared, hasLabels }) }, ...messages], tools, effort: CHAT_EFFORTS[mode] };
  // A high estimate, as in act.ts, so that the platform never cuts the conversation.
  const bytes = new TextEncoder().encode(JSON.stringify([call.messages, tools])).length;
  if (bytes / BYTES_PER_TOKEN > MODEL_WINDOW_TOKENS) {
    return refuse(413, "too_large_for_model", "The conversation is too large for one model call. Remove a source, or start a new conversation.");
  }
  return stream(model, call, request.signal);
}

async function stream(model: Model, call: ChatRequest, browser: AbortSignal): Promise<ActResult | ChatStream> {
  const encoder = new TextEncoder();
  const cancelled = new AbortController();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (given) => void (controller = given),
    cancel: () => cancelled.abort(),
  });
  let bytes = 0;
  let thoughtAt = -Infinity;
  let silence: ReturnType<typeof setTimeout> | undefined;

  // Put an event in the stream with no wait. The queue of a slow browser holds at most one reply.
  const send = (event: ChatEvent): void => {
    clearTimeout(silence);
    if (cancelled.signal.aborted) return;
    const chunk = encoder.encode(chatLine(event));
    bytes += chunk.byteLength;
    controller.enqueue(chunk);
    silence = setTimeout(think, SILENCE_MS);
  };
  const think = (): void => {
    thoughtAt = Date.now();
    send({ type: "thinking" });
  };

  let opened = false;
  let open!: () => void;
  const opening = new Promise<void>((resolve) => (open = resolve));
  const settled: Promise<{ reply: ChatEnd } | { caught: unknown }> = model
    .chat(call, {
      onOpen: () => {
        opened = true;
        silence = setTimeout(think, SILENCE_MS);
        open();
      },
      onThinking: () => {
        if (Date.now() - thoughtAt >= THINKING_MS) think();
      },
      onText: (text) => send({ type: "text", text }),
      signal: AbortSignal.any([browser, cancelled.signal]),
    })
    .then(
      (reply) => ({ reply }),
      (caught: unknown) => ({ caught }),
    );

  await Promise.race([opening, settled]);
  if (!opened) {
    const early = await settled;
    // Nobody reads this reply, because the browser left. 499 is the usual status for it in a log.
    if ("reply" in early) return refuse(499, "stopped", "The browser stopped the request.");
    const { status, error, message } = failureOf(early.caught);
    return refuse(status, error, message);
  }

  const done = settled.then((last) => {
    if ("caught" in last) {
      const { error, message } = failureOf(last.caught);
      send({ type: "error", error, message });
    } else if (last.reply.end === "complete") {
      send({ type: "end", end: "complete", calls: last.reply.calls });
    } else if (last.reply.end === "cut") {
      send({ type: "end", end: "cut" });
    }
    clearTimeout(silence);
    if (!cancelled.signal.aborted) controller.close();
    return bytes;
  });
  return { status: 200, stream: body, done };
}
