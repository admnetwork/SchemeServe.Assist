import type { FetchLike } from "../../client/auth";
import { matchInput, recordMatch, type MatchOutcome, type RuleMatch } from "../../domain/build/rules/match";
import { CALLS_IN_FLIGHT, runPool } from "../../domain/build/spec-schedule";
import type { QuestionSet } from "../../domain/question-set/types";
import { againIfSilent } from "./again-if-silent";
import { rulesCall } from "./rule-calls";

// One run of the match calls (slice 18 Task 6), with no React. useRuleMatch.ts and the evaluation (eval/e4/rules-run.ts) use it, so both
// make the same calls. The groups run at the same time, with the limits of the section calls. A group makes its second call, with the
// faults, directly after its first one.

export type MatchProgress = { match: RuleMatch; running: string[]; waiting: string[] };
export type MatchRunOptions = {
  send: FetchLike;
  signal: AbortSignal;
  // The set of now. A call and its record use the same set, also when the build changes during the call.
  setOf: () => QuestionSet;
  onProgress?: (progress: MatchProgress) => void;
  // Tells if the last call failed.
  onCall?: (failed: boolean) => void;
  onSessionEnded?: () => void;
  // Hears of the start and the end of each second try of a call that gave no sign.
  onAgain?: (isOn: boolean) => void;
};

// hasStopped is true when too many calls in a row failed, and a group still waits.
export async function runMatch(from: RuleMatch, groupIds: readonly string[], { send, signal, setOf, onProgress, onCall, onSessionEnded, onAgain }: MatchRunOptions): Promise<{ match: RuleMatch; hasStopped: boolean }> {
  const sendAgain = againIfSilent(send, (isOn) => onAgain?.(isOn));
  const running = new Set<string>();
  const waiting = new Set(groupIds);
  let match = from;
  let hasEnded = false;
  const show = () => onProgress?.({ match, running: [...running], waiting: [...waiting] });
  show();
  const { stopped } = await runPool(groupIds, async (groupId) => {
    waiting.delete(groupId);
    running.add(groupId);
    show();
    try {
      for (;;) {
        const set = setOf();
        const input = matchInput(match, groupId, set);
        if (input === null) return "next";
        const { outcome, ended } = await rulesCall(sendAgain, signal, input);
        if (signal.aborted) return "stop";
        onCall?.("failure" in outcome);
        match = recordOutcome(match, groupId, outcome, set);
        if (ended && !hasEnded) onSessionEnded?.();
        hasEnded ||= ended;
        if (ended) return "stop";
        if ("failure" in outcome) return outcome.failure.kind === "call-failed" ? "failed" : "next";
        show();
      }
    } finally {
      running.delete(groupId);
      show();
    }
  }, { limit: CALLS_IN_FLIGHT });
  return { match, hasStopped: stopped === "failures" && waiting.size > 0 };
}

// A fault of the check must not end the run with no word to the person.
export function recordOutcome(match: RuleMatch, groupId: string, outcome: MatchOutcome, set: QuestionSet): RuleMatch {
  try {
    return recordMatch(match, groupId, outcome, set);
  } catch {
    return recordMatch(match, groupId, { failure: { kind: "unreadable" } }, set);
  }
}
