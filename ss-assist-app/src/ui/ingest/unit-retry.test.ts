import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import type { MappingContext } from "../../domain/ingest/mapping-context";
import type { Unit } from "../../domain/ingest/units";
import { firstFailureText, progressBar, retryingText, unitFailureText } from "../../jobs/submission/run-words";
import { mapUnits, UNIT_RETRY, type MappingCall, type MappingProgress, type UnitJob } from "../../jobs/submission/mapping-run";

// Task 9o (Nic, 2026-11-29). The job runner calls a failed unit once more after a wait. Only unavailable, rate-limited,
// failed, and bad-reply get the second call. The waits are spread, so that a batch of units does not call again at the
// same moment. The failure line shows the Workers AI code when the route gave one. All names and values are synthetic.

const GLM = "@cf/zai-org/glm-5.3";
const JOB: UnitJob = { submission: "Synthetic submission.", facts: [{ id: "fact-1", label: "Trade", value: "synthetic", quote: "Synthetic submission." }] };

function units(count: number): Unit[] {
  return Array.from({ length: count }, (_, index) => ({ id: `unit-${index + 1}`, pageIds: [`Page${index + 1}`], context: { pages: [] } as unknown as MappingContext, tokens: 1 }));
}

const done = () => json(200, { dispositions: [], dropped: [], pageIds: [], model: GLM, durationMs: 4000, issues: [] });

const REPLIES = {
  unavailable: () => json(502, { error: "unavailable", message: "Synthetic platform text" }),
  "rate-limited": () => json(429, { error: "rate-limited", message: "Synthetic platform text" }),
  failed: () => json(502, { error: "failed", message: "Synthetic platform text", code: 5007 }),
  "bad-reply": () => json(502, { error: "bad-reply", message: "Synthetic platform text" }),
  "too-large": () => json(413, { error: "too_large_for_model", message: "Synthetic platform text" }),
  forbidden: () => json(403, { error: "forbidden_origin", message: "Synthetic platform text" }),
  "session-ended": () => json(401, { error: "unauthenticated", message: "Synthetic platform text" }),
} as const;

// A fake act route. replies gives the reply of each call of a unit in turn, by unit id. Each call records its unit and
// its start time.
function route(replies: Record<string, (() => Response)[]>) {
  const starts: { unitId: string; at: number }[] = [];
  const counts = new Map<string, number>();
  const api = fakeFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { context: { unitId: string } };
    const unitId = body.context.unitId;
    starts.push({ unitId, at: Date.now() });
    const count = counts.get(unitId) ?? 0;
    counts.set(unitId, count + 1);
    const list = replies[unitId] ?? [done];
    return list[Math.min(count, list.length - 1)]!();
  });
  return { api, starts };
}

// The context of each unit names the unit, so that the fake route knows it.
function named(list: Unit[]): Unit[] {
  return list.map((unit) => ({ ...unit, context: { unitId: unit.id } as unknown as MappingContext }));
}

function run(
  send: ReturnType<typeof fakeFetch>["fetch"],
  list: Unit[],
  options: { controller?: AbortController; current?: () => boolean; progress?: MappingProgress[]; onSessionEnded?: () => void; retryWaits?: { firstDelayMs: number; stepMs: number } } = {},
) {
  const controller = options.controller ?? new AbortController();
  return mapUnits({
    send,
    signal: controller.signal,
    current: options.current ?? (() => !controller.signal.aborted),
    job: JOB,
    units: named(list),
    onProgress: (progress) => options.progress?.push(progress),
    onSessionEnded: options.onSessionEnded,
    retryWaits: options.retryWaits,
  });
}

function unitCall(call: MappingCall | undefined): Extract<MappingCall, { kind: "unit" }> {
  if (call?.kind !== "unit") throw new Error("Not a unit call.");
  return call;
}

describe("the automatic retry of a failed unit", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits 5 s for the first retry and 2 s more for each later retry in the job, at most 15 s, and the waits are frozen", () => {
    expect(UNIT_RETRY).toEqual({ firstDelayMs: 5000, stepMs: 2000, maxSteps: 5 });
    expect(Object.isFrozen(UNIT_RETRY)).toBe(true);
  });

  it("caps the wait at 15 s: the seventh and eighth retries of a job wait 15 s", async () => {
    const failOnce = [REPLIES.failed, done];
    const replies = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`unit-${index + 1}`, failOnce]));
    const { api, starts } = route(replies);
    // A synthetic pool: 8 units fail at the start. Only 4 run at one time, so the retries are not all at once. The
    // waits that the job gives are checked from the time of each failure.
    const pending = run(api.fetch, units(8));
    await vi.advanceTimersByTimeAsync(600_000);
    await pending;
    const firstCall = new Map<string, number>();
    const waits: number[] = [];
    for (const start of starts) {
      const at = firstCall.get(start.unitId);
      if (at === undefined) firstCall.set(start.unitId, start.at);
      else waits.push(start.at - at);
    }
    expect(waits).toEqual([5000, 7000, 9000, 11000, 13000, 15000, 15000, 15000]);
  });

  it("uses the waits of the input in place of the default waits", async () => {
    const { api, starts } = route({ "unit-1": [REPLIES.failed, done] });
    const pending = run(api.fetch, units(1), { retryWaits: { firstDelayMs: 0, stepMs: 0 } });
    await vi.advanceTimersByTimeAsync(0);
    await pending;
    expect(starts.map((start) => start.at)).toEqual([0, 0]);
  });

  for (const kind of ["unavailable", "rate-limited", "failed", "bad-reply"] as const) {
    it(`${kind}: calls the unit once more after the wait, and the unit maps`, async () => {
      const { api, starts } = route({ "unit-1": [REPLIES[kind], done] });
      const pending = run(api.fetch, units(1));
      await vi.advanceTimersByTimeAsync(4999);
      expect(starts).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      const { results, calls } = await pending;
      expect(starts.map((start) => start.at)).toEqual([0, 5000]);
      expect(results).toEqual([{ unitId: "unit-1", outcome: "done", dispositions: [] }]);
      const call = unitCall(calls[0]);
      expect(call.failure).toBeNull();
      expect(call.durationMs).toBe(4000);
      expect(call.firstFailure?.kind).toBe(kind);
    });
  }

  for (const kind of ["too-large", "forbidden", "session-ended"] as const) {
    it(`${kind}: makes no second call`, async () => {
      const { api, starts } = route({ "unit-1": [REPLIES[kind], done] });
      const ended = vi.fn();
      const pending = run(api.fetch, units(1), { onSessionEnded: ended });
      await vi.advanceTimersByTimeAsync(60_000);
      const { results, calls } = await pending;
      expect(starts).toHaveLength(1);
      expect(results[0]!.outcome).toBe("failed");
      expect(unitCall(calls[0]).failure?.kind).toBe(kind);
      expect(unitCall(calls[0]).firstFailure).toBeUndefined();
      expect(ended).toHaveBeenCalledTimes(kind === "session-ended" ? 1 : 0);
    });
  }

  it("a retry that fails again: the unit fails with the kind of the second call, and keeps the first failure", async () => {
    const { api, starts } = route({ "unit-1": [REPLIES.unavailable, REPLIES.failed, done] });
    const pending = run(api.fetch, units(1));
    await vi.advanceTimersByTimeAsync(60_000);
    const { results, calls } = await pending;
    expect(starts).toHaveLength(2);
    expect(results[0]!.outcome).toBe("failed");
    const call = unitCall(calls[0]);
    expect(call.failure).toMatchObject({ kind: "failed", code: 5007 });
    expect(call.firstFailure).toMatchObject({ kind: "unavailable" });
    expect(call.firstFailure?.code).toBeUndefined();
  });

  it("reads a gateway status with no body of the route (502, 503, 504) as unavailable, and keeps the route's own failed", async () => {
    const gateway = (status: number) => () => new Response("Service Unavailable", { status, headers: { "content-type": "text/plain" } });
    for (const status of [502, 503, 504]) {
      const { api } = route({ "unit-1": [gateway(status), gateway(status)] });
      const pending = run(api.fetch, units(1));
      await vi.advanceTimersByTimeAsync(60_000);
      const { calls } = await pending;
      const call = unitCall(calls[0]);
      expect(call.failure?.kind).toBe("unavailable");
      expect(call.firstFailure?.kind).toBe("unavailable");
    }
    const { api } = route({ "unit-1": [REPLIES.failed, REPLIES.failed] });
    const pending = run(api.fetch, units(1));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(unitCall((await pending).calls[0]).failure?.kind).toBe("failed");
  });

  it("spreads the retries of a batch: 5 s, 7 s, 9 s, and 11 s", async () => {
    const failOnce = [REPLIES.failed, done];
    const { api, starts } = route({ "unit-1": failOnce, "unit-2": failOnce, "unit-3": failOnce, "unit-4": failOnce });
    const pending = run(api.fetch, units(4));
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(starts.filter((start) => start.at > 0).map((start) => start.at)).toEqual([5000, 7000, 9000, 11000]);
  });

  it("counts the wait and the retry in the parallel limit of 4", async () => {
    const failOnce = [REPLIES.failed, done];
    const { api, starts } = route({ "unit-1": failOnce, "unit-2": failOnce, "unit-3": failOnce, "unit-4": failOnce });
    const pending = run(api.fetch, units(5));
    await vi.advanceTimersByTimeAsync(4999);
    expect(starts.map((start) => start.unitId)).toEqual(["unit-1", "unit-2", "unit-3", "unit-4"]);
    await vi.advanceTimersByTimeAsync(60_000);
    const { results } = await pending;
    expect(starts.find((start) => start.unitId === "unit-5")?.at).toBe(5000);
    expect(results.map((result) => result.outcome)).toEqual(["done", "done", "done", "done", "done"]);
  });

  it("an abort during the wait ends the wait at once and sends no second call", async () => {
    const controller = new AbortController();
    const { api, starts } = route({ "unit-1": [REPLIES.unavailable, done] });
    const pending = run(api.fetch, units(1), { controller });
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(starts).toHaveLength(1);
  });

  it("a job that stops during the wait, with no abort, sends no second call", async () => {
    let live = true;
    const { api, starts } = route({ "unit-1": [REPLIES.unavailable, done] });
    const pending = run(api.fetch, units(1), { current: () => live });
    await vi.advanceTimersByTimeAsync(1000);
    live = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(starts).toHaveLength(1);
  });

  it("a second call that gives 401 ends the session once", async () => {
    const ended = vi.fn();
    const { api, starts } = route({ "unit-1": [REPLIES.unavailable, REPLIES["session-ended"]] });
    const pending = run(api.fetch, units(1), { onSessionEnded: ended });
    await vi.advanceTimersByTimeAsync(60_000);
    const { calls } = await pending;
    expect(starts).toHaveLength(2);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(unitCall(calls[0]).failure?.kind).toBe("session-ended");
  });

  it("an abort during the first call sends no retry", async () => {
    const controller = new AbortController();
    const held = deferred<Response>();
    let calls = 0;
    const api = fakeFetch(() => {
      calls += 1;
      return held.promise;
    });
    const pending = run(api.fetch, units(1), { controller });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    held.resolve(REPLIES.unavailable());
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(calls).toBe(1);
  });

  it("shows the units that wait for a retry in the progress", async () => {
    const progress: MappingProgress[] = [];
    const { api } = route({ "unit-2": [REPLIES.unavailable, done] });
    const pending = run(api.fetch, units(2), { progress });
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(progress).toContainEqual(expect.objectContaining({ step: "units", done: 1, total: 2, retrying: [2] }));
    expect(progress.at(-1)).toMatchObject({ step: "units", done: 2, total: 2 });
    // N2 of slice 19: each unit with its state.
    const states = progress.map((item) => (item.step === "units" ? item.units.map(({ state }) => state).join(" ") : ""));
    expect(states).toEqual(["waiting waiting", "running waiting", "running running", "done running", "done retrying", "done done"]);
    expect(progressBar(progress[3]!)).toMatchObject({ percent: 50, units: [{ number: 1, pages: ["Page1"], state: "done" }, { number: 2, pages: ["Page2"], state: "running" }] });
  });

  it("gives a percentage that never goes back and never shows 100% before the end", () => {
    const units = (done: number): MappingProgress => ({ step: "units", done, total: 3, units: [] });
    const clef = (done: number): MappingProgress => ({ step: "clef", done, total: 5, units: [] });
    expect([units(0), units(1), units(2), units(3), clef(0), clef(4), clef(5)].map((item) => progressBar(item)!.percent)).toEqual([0, 33, 66, null, null, null, null]);
  });

  it("shows a unit whose second call fails too as failed", async () => {
    const progress: MappingProgress[] = [];
    const pending = run(route({ "unit-1": [REPLIES.unavailable] }).api.fetch, units(1), { progress });
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(progress.at(-1)).toMatchObject({ done: 1, units: [{ state: "failed" }] });
  });

  it("reads the code of the route as a whole number of 4 digits only", async () => {
    const { api } = route({
      "unit-1": [() => json(502, { error: "failed", message: "x", code: 5007 })],
      "unit-2": [() => json(502, { error: "failed", message: "x", code: "5007" })],
      "unit-3": [() => json(502, { error: "failed", message: "x", code: 50.5 })],
      "unit-4": [() => json(502, { error: "failed", message: "x", code: 123456 })],
    });
    const pending = run(api.fetch, units(4));
    await vi.advanceTimersByTimeAsync(60_000);
    const { calls } = await pending;
    expect(calls.map((call) => unitCall(call).failure?.code)).toEqual([5007, undefined, undefined, undefined]);
  });
});

describe("the text of a unit that failed or waits for a retry", () => {
  it("adds the platform code after the reason only when the route gave one", () => {
    expect(unitFailureText({ kind: "failed", durationMs: 15369, code: 5007 })).toBe("The model call failed after 15.369 s: platform error 5007. Its pages are not covered.");
    expect(unitFailureText({ kind: "failed", durationMs: 15369 })).toBe("The model call failed after 15.369 s. Its pages are not covered.");
    expect(unitFailureText({ kind: "rate-limited", durationMs: 2500, code: 3040 })).toBe("The model call failed after 2.500 s: rate limited, platform error 3040. Its pages are not covered.");
    expect(unitFailureText({ kind: "rate-limited", durationMs: 2500 })).toBe("The model call failed after 2.500 s: rate limited. Its pages are not covered.");
  });

  it("says that the first call failed and that Assist tried once more", () => {
    expect(firstFailureText({ kind: "failed", durationMs: 15369, code: 5007 })).toBe("The first call failed after 15.369 s: platform error 5007. Assist tried once more.");
    expect(firstFailureText({ kind: "unavailable", durationMs: 2500 })).toBe("The first call failed after 2.500 s: timed out or platform unavailable. Assist tried once more.");
  });

  it("names the units that wait for a retry", () => {
    expect(retryingText([])).toBe("");
    expect(retryingText([3])).toBe("Unit 3 failed. Assist tries it once more.");
    expect(retryingText([1, 2])).toBe("Units 1 and 2 failed. Assist tries them once more.");
    expect(retryingText([1, 2, 4])).toBe("Units 1, 2, and 4 failed. Assist tries them once more.");
  });
});

// 2026-12-02: the route repairs model text with broken encoding and counts the repaired texts. Review N1: only a unit
// that code uses counts them. Review N2: the browser reads the body again with no second repair.
describe("the repaired texts of a unit", () => {
  const body = (dispositions: unknown[], repaired: number, dropped: unknown[] = []) => () =>
    json(200, { dispositions, dropped, repaired, pageIds: [], model: GLM, durationMs: 4000, issues: [] });

  it("keeps the count of a unit that code uses, and repairs no text a second time", async () => {
    // The text after the route repair holds "Â£" again only in this synthetic body, to show that the browser keeps it.
    const disposition = { factId: "fact-1", state: "not relevant", reason: "A fee of Â£5." };
    const { api } = route({ "unit-1": [body([disposition], 1)] });
    const { results, calls } = await run(api.fetch, units(1));
    expect(results[0]).toEqual({ unitId: "unit-1", outcome: "done", dispositions: [disposition] });
    expect(unitCall(calls[0]).repaired).toBe(1);
  });

  it("counts nothing for a unit that fails for an unknown id", async () => {
    const { api } = route({ "unit-1": [body([{ factId: "fact-9", state: "not relevant", reason: "r" }], 2)] });
    const { calls } = await run(api.fetch, units(1), { retryWaits: { firstDelayMs: 0, stepMs: 0 } });
    expect(unitCall(calls[0]).repaired).toBeUndefined();
  });
});
