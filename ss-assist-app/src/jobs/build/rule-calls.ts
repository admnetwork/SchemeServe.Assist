import type { FetchLike } from "../../client/auth";
import type { MatchOutcome } from "../../domain/build/rules/match";
import { parseRulesReply, type RulesInput } from "../../domain/build/rules/match-reply";
import { sendAct } from "../submission/mapping-run";
import { callFailure, callFailureText } from "./spec-calls";

// The match call of one group of units (slice 18 Task 6), through the act route of the Worker. ended is true when the session ended.
export async function rulesCall(send: FetchLike, signal: AbortSignal, input: RulesInput): Promise<{ outcome: MatchOutcome; ended: boolean }> {
  const reply = await sendAct(send, { task: "build-rules", ...input }, signal);
  if (reply === null || reply.status !== 200) {
    const failure = callFailure(reply);
    return { outcome: { failure: failure.error === "too-large" ? { kind: "too-large" } : { kind: "call-failed", message: callFailureText(failure) } }, ended: reply?.status === 401 };
  }
  const parsed = parseRulesReply((reply.body as { reply?: unknown } | null | undefined)?.reply);
  return { outcome: parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } }, ended: false };
}
