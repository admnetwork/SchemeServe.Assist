import type { FetchLike } from "../../client/auth";
import { MAX_AUDIO_BYTES, type TranscribeAnswer, type TranscribeRequestBody } from "../../domain/voice/transcribe";

// The one function that sends audio. The audio goes to the model as spoken, also with "Hide personal data".

const ROUTE = "/apps/assist/api/transcribe";

// The errors of the route that have their own text. rate-limited: the model is busy. too-many-requests: this person is over
// the limit of the Worker. unreachable: the request did not reach the Worker.
export const SEND_PROBLEMS = ["rate-limited", "too-many-requests", "time-limit", "unavailable", "unreadable-audio", "unsupported_type", "too_large", "refused", "unreachable", "failed"] as const;
export type SendProblem = (typeof SEND_PROBLEMS)[number];

export type AudioAnswer = { ok: true; answer: TranscribeAnswer } | { ok: false; problem: SendProblem };

const failed = (problem: SendProblem): AudioAnswer => ({ ok: false, problem });

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  // One call for all the bytes has too many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

const isLength = (value: unknown): value is number | null => value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);

function readAnswer(body: unknown): TranscribeAnswer | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const { text, audioMs, speechMs, unsure, overlapWords } = body as Record<string, unknown>;
  return typeof text === "string" && isLength(audioMs) && isLength(speechMs) 
    ? { text: text.trim(), audioMs, speechMs, unsure: unsure === true, overlapWords: typeof overlapWords === "number" && Number.isInteger(overlapWords) && overlapWords >= 0 ? overlapWords : null }
    : undefined;
}

export async function sendAudio(send: FetchLike, { blob, type }: { blob: Blob; type: string }, names: readonly string[], signal: AbortSignal): Promise<AudioAnswer> {
  if (blob.size > MAX_AUDIO_BYTES) return failed("too_large");
  let response: Response;
  try {
    const body: TranscribeRequestBody = { audio: await base64Of(blob), type, language: "en", names };
    response = await send(ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    return failed("unreachable");
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (response.status === 200) {
    const answer = readAnswer(body);
    return answer ? { ok: true, answer } : failed("failed");
  }
  const error = (body as { error?: unknown } | null | undefined)?.error;
  // The Worker could not check the limit of the person, so it called no model.
  if (error === "limit_unavailable") return failed("unavailable");
  const known = SEND_PROBLEMS.find((problem) => problem === error);
  if (known) return failed(known);
  return failed(response.status === 401 || response.status === 403 ? "refused" : "failed");
}
