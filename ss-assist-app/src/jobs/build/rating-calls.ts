import type { FetchLike } from "../../client/auth";
import type { ReadOutcome } from "../../domain/build/ratings/read";
import { parseRatingsReply, type RatingsInput } from "../../domain/build/ratings/reply";
import { sendAct } from "../submission/mapping-run";
import { callFailure, callFailureText } from "./spec-calls";

// The call that reads the rate tables in one group of units (slice 12 Part B Task 19), through the act route of the Worker. ended is
// true when the session ended.
export async function ratingsCall(send: FetchLike, signal: AbortSignal, input: RatingsInput): Promise<{ outcome: ReadOutcome; ended: boolean }> {
  const reply = await sendAct(send, { task: "build-ratings", ...input }, signal);
  if (reply === null || reply.status !== 200) {
    const failure = callFailure(reply);
    return { outcome: { failure: failure.error === "too-large" ? { kind: "too-large" } : { kind: "call-failed", message: callFailureText(failure) } }, ended: reply?.status === 401 };
  }
  const parsed = parseRatingsReply((reply.body as { reply?: unknown } | null | undefined)?.reply);
  return { outcome: parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } }, ended: false };
}
