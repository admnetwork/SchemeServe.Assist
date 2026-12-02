import type { CallCounts } from "../recorder/server";
import { sameCounts } from "./live";

// The wait of the live tier for the end of a run (slice 5 Task 29, review O5). It is a pure function of the recorder
// counts, the review state, and a clock, so that a test can give a fake clock. The ingestion task gives the real ones.
// It never fails on its own. It gives how the wait ended, and the spec judges the run (runVerdict in live.ts).
// - ended: the review is open, each call that started has ended, and the counts did not change for quietMs since the
//   review opened. So the Clef calls that start after the review opens have started.
// - failed: a model call failed, and each call has ended. The run is incomplete, so the wait stops early.
// - stray: a call of an earlier run ended during this run. The run is incomplete, so the wait stops early.
// - no-call: after noCallMs, no model call started and no review opened. The drop did not start a model job.
// - timeout: timeoutMs passed.

export type WaitOptions = {
  status: () => Promise<CallCounts>;
  reviewOpen: () => Promise<boolean>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  timeoutMs: number;
  // The time with no change of the counts after the review opened. Default 5 s.
  quietMs?: number;
  // The time between two reads. Default 1 s.
  pollMs?: number;
  // The time to wait for the first model call or the review. Default 5 min.
  noCallMs?: number;
};

export type RunEnd = { end: "ended" | "failed" | "stray" | "no-call" | "timeout"; reviewOpen: boolean; calls: CallCounts };

const QUIET_MS = 5_000;
const POLL_MS = 1_000;
const NO_CALL_MS = 5 * 60_000;

// Each call that started has ended: it was recorded, or it failed.
function allEnded(calls: CallCounts): boolean {
  return calls.attempts === calls.recorded + calls.failed;
}

export async function waitForRunEnd(options: WaitOptions): Promise<RunEnd> {
  const { status, reviewOpen: isOpen, now, sleep, timeoutMs } = options;
  const quietMs = options.quietMs ?? QUIET_MS;
  const pollMs = options.pollMs ?? POLL_MS;
  const noCallMs = options.noCallMs ?? NO_CALL_MS;
  const start = now();
  let calls = await status();
  let quietSince = start;
  let reviewOpen = false;
  for (;;) {
    const open = await isOpen();
    // The quiet time starts again when the review opens.
    if (open && !reviewOpen) quietSince = now();
    reviewOpen = open;
    const elapsed = now() - start;
    if (calls.stray > 0) return { end: "stray", reviewOpen, calls };
    if (calls.failed > 0 && allEnded(calls)) return { end: "failed", reviewOpen, calls };
    if (reviewOpen && allEnded(calls) && now() - quietSince >= quietMs) return { end: "ended", reviewOpen, calls };
    if (!reviewOpen && calls.attempts === 0 && elapsed >= noCallMs) return { end: "no-call", reviewOpen, calls };
    if (elapsed >= timeoutMs) return { end: "timeout", reviewOpen, calls };
    await sleep(pollMs);
    const next = await status();
    if (!sameCounts(next, calls)) quietSince = now();
    calls = next;
  }
}

export type QuietOptions = Pick<WaitOptions, "status" | "now" | "sleep" | "timeoutMs"> & { quietMs: number; pollMs: number };

// The wait of a replay test with no review to wait for (slice 5 Task 30, review N2), such as an entry with no recordings
// or the strict mocks spec. It ends when each call that started has ended, and the counts did not change for quietMs.
// So no late miss of the test reaches the next test. quiet is false when timeoutMs passed first.
export async function waitForQuietCalls(options: QuietOptions): Promise<{ quiet: boolean; calls: CallCounts }> {
  const { status, now, sleep, timeoutMs, quietMs, pollMs } = options;
  const start = now();
  let calls = await status();
  let quietSince = start;
  for (;;) {
    if (allEnded(calls) && now() - quietSince >= quietMs) return { quiet: true, calls };
    if (now() - start >= timeoutMs) return { quiet: false, calls };
    await sleep(pollMs);
    const next = await status();
    if (!sameCounts(next, calls)) quietSince = now();
    calls = next;
  }
}
