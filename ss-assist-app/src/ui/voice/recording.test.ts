import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeMicrophone, type FakeMicrophone } from "../../../test/fake-recorder";
import { startTalk, type RecordedPart, type Talk } from "./recording";

// The change from one recorder to the next, with a clock that the test controls (slice 13 Task 25).

type Later = (run: () => void, ms: number) => void;

// The browser gives a timer of the page no shorter time than this, as in a tab that is hidden for a long time.
let slowest = 0;
let isHeld = false;
let held = new Set<() => void>();
// The timers of the browser. A hold does not stop them.
let later: Later;

// The timers of the page wait during a hold. A recorder gives no chunks during a sleep, so these tests have none.
// Then all of them run in one wake, as after a sleep.
async function hold(ms: number) {
  isHeld = true;
  await vi.advanceTimersByTimeAsync(ms);
  isHeld = false;
  const runs = [...held];
  held = new Set();
  for (const run of runs) run();
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  const { setTimeout: timeout, setInterval: interval } = globalThis;
  later = (run, ms) => void timeout(run, ms);
  const paged = (run: () => void) => () => (isHeld ? void held.add(run) : run());
  vi.stubGlobal("setTimeout", (run: () => void, ms: number) => timeout(paged(run), ms));
  vi.stubGlobal("setInterval", (run: () => void, ms: number) => interval(paged(run), Math.max(ms, slowest)));
  slowest = 0;
  isHeld = false;
  held = new Set();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function talk(mic: FakeMicrophone): Promise<{ parts: RecordedPart[]; ends: unknown[]; talk: Talk }> {
  const parts: RecordedPart[] = [];
  const ends: unknown[] = [];
  const running = startTalk(mic.browser, { started: () => {}, part: (part) => parts.push(part), ended: (why) => ends.push(why), refused: () => {} });
  await pass(0);
  return { parts, ends, talk: running };
}

const times = async (parts: readonly RecordedPart[]) =>
  Promise.all(parts.map(async ({ blob }) => JSON.parse((await blob.text()).replace(/^[^{]*/, "")) as { from: number; to: number }));
const lengths = (parts: readonly RecordedPart[]) => parts.map(({ ms }) => ms);

async function expectNoGap(parts: readonly RecordedPart[]) {
  const all = await times(parts);
  for (let at = 1; at < all.length; at += 1) expect(all[at - 1].to).toBeGreaterThanOrEqual(all[at].from);
}

describe("the change of the recorder", () => {
  it("gives parts of about 28 seconds for ten minutes, so each part is one window of the model", async () => {
    const { parts, talk: running, ends } = await talk(fakeMicrophone({ later }));
    await pass(600_000);
    running.stop();
    await pass(100);
    expect(Math.max(...lengths(parts))).toBeLessThanOrEqual(29_000);
    expect(parts.length).toBeGreaterThanOrEqual(21);
    await expectNoGap(parts);
    expect(ends).toEqual([undefined]);
  });

  it("goes on when the browser refuses each second recorder by events", async () => {
    const { parts, talk: running, ends } = await talk(fakeMicrophone({ later, together: "events" }));
    await pass(600_000);
    running.stop();
    await pass(100);
    expect(Math.max(...lengths(parts))).toBeLessThanOrEqual(29_000);
    expect(parts.length).toBeGreaterThanOrEqual(21);
    for (const { gapMs } of parts.slice(1)) {
      expect(gapMs).toBeGreaterThan(0);
      expect(gapMs).toBeLessThan(100);
    }
    expect(ends).toEqual([undefined]);
  });

  it.each([
    ["in the overlap", 27_000, 60_000],
    ["in the overlap, for five minutes", 27_000, 300_000],
    ["before the overlap", 15_000, 170_000],
    ["just before the next recorder starts", 25_990, 60_000],
  ])("goes on after a wake from a sleep %s", async (_, before, asleep) => {
    const { parts, talk: running, ends } = await talk(fakeMicrophone({ later, chunks: false }));
    await pass(before);
    await hold(asleep);
    const atWake = Date.now();
    await pass(300_000);
    running.stop();
    await pass(100);
    await expectNoGap(parts);
    // The page cannot act while it sleeps. Each part that starts after the wake has the usual length.
    const all = await times(parts);
    all.forEach(({ from, to }) => {
      if (from > atWake) expect(to - from).toBeLessThanOrEqual(29_000);
      else expect(to).toBeLessThanOrEqual(atWake + 30_000 - Math.min(28_000, atWake - from) + 1000);
    });
    expect(ends).toEqual([undefined]);
  });

  it("goes on when the stop event of a recorder never comes", async () => {
    const mic = fakeMicrophone({ later, losesStop: true });
    const { parts, talk: running, ends } = await talk(mic);
    await pass(200_000);
    running.stop();
    await pass(5000);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(ends).toEqual([undefined]);
    expect(mic.isOn()).toBe(false);
  });

  const overlaps = async (parts: readonly RecordedPart[]) => {
    const all = await times(parts);
    return all.slice(1).map(({ from }, at) => all[at].to - from);
  };

  it("changes on time by the chunks of the recorder when the timers of the page run once a minute", async () => {
    slowest = 60_000;
    const mic = fakeMicrophone({ later });
    const { parts, talk: running, ends } = await talk(mic);
    await pass(600_000);
    running.stop();
    await pass(100);
    expect(Math.max(...lengths(parts))).toBeLessThanOrEqual(29_000);
    for (const ms of await overlaps(parts)) {
      expect(ms).toBeGreaterThanOrEqual(1500);
      expect(ms).toBeLessThanOrEqual(2600);
    }
    expect(ends).toEqual([undefined]);
  });

  it("does each step one time when the timer and the chunks both run", async () => {
    const mic = fakeMicrophone({ later });
    const { parts, talk: running } = await talk(mic);
    await pass(200_000);
    running.stop();
    await pass(100);
    expect(parts).toHaveLength(8);
    expect(mic.recorders).toHaveLength(8);
  });

  it("gives the real overlap when the timers run once a minute and no chunk comes", async () => {
    slowest = 60_000;
    const { parts, talk: running } = await talk(fakeMicrophone({ later, chunks: false }));
    await pass(300_000);
    running.stop();
    await pass(100);
    expect(parts[0].overlapMs).toBeUndefined();
    expect(parts.slice(1).map(({ overlapMs }) => overlapMs)).toEqual(await overlaps(parts));
    expect(parts[1].overlapMs).toBeGreaterThan(50_000);
  });
});
