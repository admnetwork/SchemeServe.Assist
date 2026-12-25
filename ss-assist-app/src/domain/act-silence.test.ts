import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAct } from "../../test/act-stream";
import { ACT_SILENCE_LIMIT_MS, ACT_WORKING_LINE, ActNoAnswer, fetchAct } from "./act-stream";

// An act call whose connection is dead: not even the working line of the Worker comes. All values are made up.

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// The reply comes when the test calls open. The fake ignores the abort, as a request that hangs can do.
function start(init: RequestInit = {}) {
  let open!: (response: Response) => void;
  let fail!: (error: unknown) => void;
  const signals: (AbortSignal | null | undefined)[] = [];
  const lines: unknown[] = [];
  const sent = fetchAct((_url, given) => (signals.push(given.signal), new Promise<Response>((resolve, reject) => ([open, fail] = [resolve, reject]))), "/act", { method: "POST", ...init }, (phase) => lines.push(phase));
  let ended: unknown;
  sent.then((value) => (ended = value), (error: unknown) => (ended = error));
  return { open: (response: Response) => open(response), fail: (error: unknown) => fail(error), ended: () => ended, aborted: () => signals[0]?.aborted, lines };
}

describe("fetchAct", () => {
  it("stops the request when no byte comes for the limit, before the reply", async () => {
    const call = start();
    await wait(ACT_SILENCE_LIMIT_MS - 1);
    expect(call.ended()).toBeUndefined();
    await wait(1);
    expect(call.ended()).toBeInstanceOf(ActNoAnswer);
    expect(call.aborted()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops the request when the lines end before the reply does", async () => {
    const call = start();
    call.open(openAct(ACT_WORKING_LINE).response);
    await wait(ACT_SILENCE_LIMIT_MS - 1);
    expect(call.ended()).toBeUndefined();
    await wait(1);
    expect(call.ended()).toBeInstanceOf(ActNoAnswer);
    expect(call.aborted()).toBe(true);
  });

  it("never stops while the working lines come, and gives the reply", async () => {
    const reply = openAct(ACT_WORKING_LINE);
    const call = start();
    call.open(reply.response);
    for (let time = 0; time < 2_000_000; time += 15_000) {
      await wait(15_000);
      reply.send(ACT_WORKING_LINE);
    }
    expect(call.ended()).toBeUndefined();
    reply.end({ ok: 1 });
    await wait(0);
    expect(await (call.ended() as Response).json()).toEqual({ ok: 1 });
    expect(call.lines.length).toBeGreaterThan(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts each byte, so a large result on a slow connection does not stop", async () => {
    const reply = openAct(ACT_WORKING_LINE);
    const call = start();
    call.open(reply.response);
    for (const piece of ['{"type":"result",', '"status":200,', '"body":{}}\n']) {
      await wait(ACT_SILENCE_LIMIT_MS - 1);
      expect(call.ended()).toBeUndefined();
      reply.send(piece);
    }
    await wait(0);
    expect((call.ended() as Response).status).toBe(200);
  });

  it("gives a large body, such as the image of a page, more time to go out", async () => {
    const call = start({ body: "a".repeat(5_000_000) });
    await wait(ACT_SILENCE_LIMIT_MS + 99_000);
    expect(call.ended()).toBeUndefined();
    await wait(1_000);
    expect(call.ended()).toBeInstanceOf(ActNoAnswer);
  });

  it("waits one more time after the computer slept, and stops when still nothing comes", async () => {
    const call = start();
    await wait(1_000);
    vi.setSystemTime(Date.now() + 3_600_000);
    await wait(ACT_SILENCE_LIMIT_MS - 1_000);
    expect(call.ended()).toBeUndefined();
    await wait(ACT_SILENCE_LIMIT_MS);
    expect(call.ended()).toBeInstanceOf(ActNoAnswer);
  });

  it("gives the abort of the person, before the reply and during it, and not a dead connection", async () => {
    for (const isOpen of [false, true]) {
      const stop = new AbortController();
      const call = start({ signal: stop.signal });
      if (isOpen) call.open(openAct(ACT_WORKING_LINE).response);
      await wait(1_000);
      stop.abort();
      await wait(0);
      expect(call.ended()).toMatchObject({ name: "AbortError" });
      expect(call.aborted()).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("gives the error of a request that fails", async () => {
    const call = start();
    const error = new TypeError("synthetic");
    call.fail(error);
    await wait(0);
    expect(call.ended()).toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });
});
