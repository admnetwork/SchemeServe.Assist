// POST /apps/assist/api/transcribe (slice 13 Task 24). One request sends one recording to Whisper and gives its text.
// The request, its limits, and the answer are in src/domain/voice/transcribe.ts.
//
// The audio and the text are personal data. The route stores nothing. No log, error, or usage event holds the audio, the
// text, or a name of the page.
//
// The body is JSON with the audio in base64, not a raw body or a form:
// - Whisper takes base64, so the Worker does not encode the audio again.
// - The names and the language go in the body. A URL or a header can go in a log of the platform.
// - Another site cannot send JSON without a CORS preflight, as in act.ts. It can send a form.
//
// Statuses: 200 { text, audioMs, speechMs }. 405, 403, 415 unsupported_media_type, and 400 as in chat.ts. 413 too_large.
// 415 unsupported_type for a recording of another type, or with first bytes that do not match its type. A model error has
// the status of modelErrorStatus, 504 time-limit, or 422 unreadable-audio. The status is 499 when the page left, and only
// the usage event shows it.
// Like the chat route, this route has no rate limit of its own. The limit of the platform gives 429 rate-limited.

import { isEnvironmentName } from "../../domain/environments";
import { MAX_AUDIO_BYTES, readTranscribeRequest, type TranscribeAnswer } from "../../domain/voice/transcribe";
import { originAllowed, type AccessAllowed, type AccessEnv } from "../access";
import { ModelError, type Transcriber } from "../model";
import { transcribePrompt } from "../prompts/transcribe";
import type { RouteObserver } from "../usage/collector";
import { isJson, modelErrorStatus, readLimited, type ActResult } from "./act";

// The base64 of the largest recording, and room for the other fields.
export const MAX_TRANSCRIBE_BODY_BYTES = Math.ceil(MAX_AUDIO_BYTES / 3) * 4 + 16 * 1024;

// The code of Workers AI for bytes that it cannot decode. The errors page does not list it. The probe of slice 13 Task 24
// got it for a recording with no header and for bytes that are no recording.
const UNREADABLE_AUDIO_CODE = 3030;

const REFUSAL_STATUS = { bad_request: 400, unsupported_type: 415, too_large: 413 } as const;

function refuse(status: number, error: string, message: string): ActResult {
  return { status, body: { error, message } };
}

// Log the kind and the numbers of a failure. A ModelError holds no platform text, and its message is a fixed sentence.
function failureOf(caught: unknown): ActResult {
  const failure = caught instanceof ModelError ? caught : new ModelError("failed");
  const { status, code } = failure;
  const answer = failure.timedOut
    ? refuse(504, "time-limit", "The model reached its time limit. Record a shorter part.")
    : code === UNREADABLE_AUDIO_CODE
      ? refuse(422, "unreadable-audio", "The model cannot read this recording. Record it again.")
      : refuse(modelErrorStatus(failure.kind), failure.kind, failure.message);
  const { error: kind } = answer.body as { error: string };
  console.warn(JSON.stringify({ event: "transcribe.model_error", kind, status, code }));
  return answer;
}

export async function transcribe(request: Request, env: AccessEnv, access: AccessAllowed | "local", model: Transcriber, observer?: RouteObserver): Promise<ActResult> {
  if (request.method !== "POST") return refuse(405, "method_not_allowed", "Use POST.");
  if (!originAllowed(request, new URL(request.url), env, access === "local")) return refuse(403, "forbidden_origin", "The request must come from the Assist page.");
  if (!isJson(request)) return refuse(415, "unsupported_media_type", "The request must be application/json.");
  if (access !== "local") {
    if (!isEnvironmentName(access.environment)) return refuse(500, "unknown_environment", "The Worker environment is not known.");
    if (access.accountId === null) return refuse(403, "no_account", "Your SchemeServe session has no account id.");
  }

  const declared = Number(request.headers.get("Content-Length") ?? "0");
  const raw = Number.isFinite(declared) && declared <= MAX_TRANSCRIBE_BODY_BYTES ? await readLimited(request, MAX_TRANSCRIBE_BODY_BYTES) : null;
  if (raw === null) return refuse(413, "too_large", "The recording is too large. Record a shorter part.");
  let body: unknown;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return refuse(400, "bad_request", "The request body must be JSON.");
  }
  const read = readTranscribeRequest(body);
  if (!read.ok) return refuse(REFUSAL_STATUS[read.error], read.error, read.message);

  const { audio, audioBytes, language, names } = read.request;
  observer?.measure({ requestBytes: raw.bytes, fileBytes: audioBytes });
  try {
    const reply = await model.transcribe({ audio, language, prompt: transcribePrompt(names) }, request.signal);
    if (reply.end === "stopped") return refuse(499, "stopped", "The browser stopped the request.");
    const answer: TranscribeAnswer = { text: reply.text, audioMs: reply.audioMs ?? null, speechMs: reply.speechMs ?? null };
    return { status: 200, body: answer };
  } catch (caught) {
    return failureOf(caught);
  }
}
