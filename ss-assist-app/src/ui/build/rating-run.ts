import type { FetchLike } from "../../client/auth";
import { readInput, recordRead, type RatingRead, type ReadOutcome } from "../../domain/build/ratings/read";
import { CALLS_IN_FLIGHT, runPool } from "../../domain/build/spec-schedule";
import type { QuestionSet } from "../../domain/question-set/types";
import { againIfSilent } from "./again-if-silent";
import { ratingsCall } from "./rating-calls";

// One run of the calls that read the rate tables (slice 12 Part B Task 19), with no React. The editor of Task 20b and the evaluation
// (eval/e4/ratings-run.ts) use it, so both make the same calls. The groups run at the same time, with the limits of the section calls. A
// group makes its second call, with the faults, directly after its first one.

export type ReadProgress = { read: RatingRead; running: string[]; waiting: string[] };
export type ReadRunOptions = {
  send: FetchLike;
  signal: AbortSignal;
  // The set of now. A call and its record use the same set, also when the build changes during the call.
  setOf: () => QuestionSet;
  onProgress?: (progress: ReadProgress) => void;
  // Tells if the last call failed.
  onCall?: (failed: boolean) => void;
  onSessionEnded?: () => void;
  // Hears of the start and the end of each second try of a call that gave no sign.
  onAgain?: (isOn: boolean) => void;
};

// hasStopped is true when too many calls in a row failed, and a group still waits.
export async function runRead(from: RatingRead, groupIds: readonly string[], { send, signal, setOf, onProgress, onCall, onSessionEnded, onAgain }: ReadRunOptions): Promise<{ read: RatingRead; hasStopped: boolean }> {
  const sendAgain = againIfSilent(send, (isOn) => onAgain?.(isOn));
  const running = new Set<string>();
  const waiting = new Set(groupIds);
  let read = from;
  let hasEnded = false;
  const show = () => onProgress?.({ read, running: [...running], waiting: [...waiting] });
  show();
  const { stopped } = await runPool(groupIds, async (groupId) => {
    waiting.delete(groupId);
    running.add(groupId);
    show();
    try {
      for (;;) {
        const set = setOf();
        const input = readInput(read, groupId, set);
        if (input === null) return "next";
        const { outcome, ended } = await ratingsCall(sendAgain, signal, input);
        if (signal.aborted) return "stop";
        onCall?.("failure" in outcome);
        read = recordReadOutcome(read, groupId, outcome, set);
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
  return { read, hasStopped: stopped === "failures" && waiting.size > 0 };
}

// A fault of the check must not end the run with no word to the person.
export function recordReadOutcome(read: RatingRead, groupId: string, outcome: ReadOutcome, set: QuestionSet): RatingRead {
  try {
    return recordRead(read, groupId, outcome, set);
  } catch {
    return recordRead(read, groupId, { failure: { kind: "unreadable" } }, set);
  }
}
