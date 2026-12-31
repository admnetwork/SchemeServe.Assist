import { describe, expect, it } from "vitest";
import type { CallCounts } from "../recorder/server";
import { waitForQuietCalls, waitForRunEnd, type WaitOptions } from "./settle";

// The wait of the live tier for the end of a run (review O5 of Task 29). It is a pure function of the recorder counts,
// the review state, and a clock, so the test gives a fake clock. sleep moves the clock. No real time passes.

type Step = { at: number; calls?: Partial<CallCounts>; open?: boolean };

const ZERO: CallCounts = { attempts: 0, recorded: 0, failed: 0, stray: 0 };

// A script of states by time. Each read gives the last state at or before the current time.
function scripted(steps: Step[], overrides: Partial<WaitOptions> = {}): { options: WaitOptions; clock: () => number } {
  let time = 0;
  const stateAt = (): { calls: CallCounts; open: boolean } => {
    let calls = ZERO;
    let open = false;
    for (const step of steps) {
      if (step.at > time) break;
      if (step.calls !== undefined) calls = { ...ZERO, ...step.calls };
      if (step.open !== undefined) open = step.open;
    }
    return { calls, open };
  };
  const options: WaitOptions = {
    status: async () => stateAt().calls,
    reviewOpen: async () => stateAt().open,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    timeoutMs: 25 * 60_000,
    ...overrides,
  };
  return { options, clock: () => time };
}

describe("waitForRunEnd", () => {
  it("ends when the review is open, each call has ended, and the counts stay the same for the quiet time", async () => {
    const { options, clock } = scripted([
      { at: 0, calls: { attempts: 1 } },
      { at: 120_000, calls: { attempts: 2, recorded: 1 } },
      { at: 240_000, calls: { attempts: 2, recorded: 2 }, open: true },
    ]);
    const result = await waitForRunEnd(options);
    expect(result).toEqual({ end: "ended", reviewOpen: true, calls: { ...ZERO, attempts: 2, recorded: 2 } });
    expect(clock()).toBeGreaterThanOrEqual(245_000);
    expect(clock()).toBeLessThan(250_000);
  });

  it("starts the quiet time again when the review opens, so a Clef call that starts after it opens is waited for", async () => {
    const { options } = scripted([
      { at: 0, calls: { attempts: 1, recorded: 1 } },
      { at: 60_000, open: true },
      { at: 63_000, calls: { attempts: 2, recorded: 1 } },
      { at: 90_000, calls: { attempts: 2, recorded: 2 } },
    ]);
    expect(await waitForRunEnd(options)).toEqual({ end: "ended", reviewOpen: true, calls: { ...ZERO, attempts: 2, recorded: 2 } });
  });

  it("stops early when a call failed and each call has ended", async () => {
    const { options, clock } = scripted([
      { at: 0, calls: { attempts: 1 } },
      { at: 30_000, calls: { attempts: 1, failed: 1 } },
    ]);
    expect((await waitForRunEnd(options)).end).toBe("failed");
    expect(clock()).toBeLessThan(32_000);
  });

  it("stops early on a call of an earlier run", async () => {
    const { options } = scripted([{ at: 0, calls: { attempts: 1 } }, { at: 10_000, calls: { attempts: 1, stray: 1 } }]);
    expect((await waitForRunEnd(options)).end).toBe("stray");
  });

  it("stops after the no-call time when no model call started and no review opened", async () => {
    const { options, clock } = scripted([], { noCallMs: 5 * 60_000 });
    expect(await waitForRunEnd(options)).toEqual({ end: "no-call", reviewOpen: false, calls: ZERO });
    expect(clock()).toBeGreaterThanOrEqual(5 * 60_000);
    expect(clock()).toBeLessThan(5 * 60_000 + 2_000);
  });

  it("stops at the time limit when a call never ends", async () => {
    const { options, clock } = scripted([{ at: 0, calls: { attempts: 1 } }], { timeoutMs: 10 * 60_000 });
    expect(await waitForRunEnd(options)).toEqual({ end: "timeout", reviewOpen: false, calls: { ...ZERO, attempts: 1 } });
    expect(clock()).toBeGreaterThanOrEqual(10 * 60_000);
  });
});

// The wait of a replay test that has no review to wait for (slice 5 Task 30, review N2): an entry with no recordings, or
// the strict mocks spec. Its calls miss, so the run stops early. The wait ends when each call has ended and the counts
// stay the same for the quiet time, so no late miss reaches the next test.
describe("waitForQuietCalls", () => {
  it("ends when each call has ended and the counts stay the same for the quiet time", async () => {
    const { options, clock } = scripted([
      { at: 0, calls: { attempts: 1 } },
      { at: 2_000, calls: { attempts: 1, failed: 1 } },
      { at: 2_500, calls: { attempts: 2, failed: 1 } },
      { at: 3_000, calls: { attempts: 2, failed: 2 } },
    ]);
    const result = await waitForQuietCalls({ status: options.status, now: options.now, sleep: options.sleep, timeoutMs: 60_000, quietMs: 1_000, pollMs: 100 });
    expect(result).toEqual({ quiet: true, calls: { ...ZERO, attempts: 2, failed: 2 } });
    expect(clock()).toBeGreaterThanOrEqual(4_000);
    expect(clock()).toBeLessThan(4_300);
  });

  it("does not end while a call that started has not ended, and gives quiet false at the timeout", async () => {
    const { options, clock } = scripted([{ at: 0, calls: { attempts: 1 } }]);
    const result = await waitForQuietCalls({ status: options.status, now: options.now, sleep: options.sleep, timeoutMs: 10_000, quietMs: 1_000, pollMs: 100 });
    expect(result).toEqual({ quiet: false, calls: { ...ZERO, attempts: 1 } });
    expect(clock()).toBeGreaterThanOrEqual(10_000);
  });
});
