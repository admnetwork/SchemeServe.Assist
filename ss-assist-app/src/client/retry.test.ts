import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json } from "../../test/fake-fetch";
import { jobIdsOf } from "../../test/usage-jobs";
import { createApiClient, type ApiClient } from "./api";
import { pacedReads, READ_RETRIES, ReadStoppedError, retryAfterMs, type RunReadOptions } from "./retry";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// SchemeServe returns 429 on a burst of reads. pacedReads makes one queue for a session API. It sends its GETs one at
// a time, with a pause between them. After a 429, a network failure, or a 500, 502, 503, or 504, it waits and sends the same GET again. It never sends a write again.
// The design and the values come from the experiment: ss-intent-assistant/public/client.js:88-100 and :273-326,
// docs/build-loop.md:471-474. Synthetic data only.

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

function tooMany(retryAfter?: string): Response {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (retryAfter !== undefined) headers["retry-after"] = retryAfter;
  return new Response(JSON.stringify({ error: "synthetic" }), { status: 429, headers });
}

// A fake fetch that gives each answer in turn, then 200. It records the time of each send.
function answers(...list: (() => Response)[]) {
  let index = 0;
  const times: number[] = [];
  const fake = fakeFetch(() => {
    times.push(Date.now());
    return index < list.length ? list[index++]() : json(200, { id: 1 });
  });
  return { ...fake, times };
}

const START = Date.parse("2026-11-27T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

function client(fetch: ReturnType<typeof fakeFetch>["fetch"]) {
  return createApiClient(devSession(), { fetch });
}

// The reads of one run, on a new queue.
function runReads(api: ApiClient, options: RunReadOptions) {
  return pacedReads(api).reads(options);
}

describe("retryAfterMs", () => {
  it("reads seconds and an HTTP date, and gives undefined for other text", () => {
    expect(retryAfterMs("5", START)).toBe(5000);
    expect(retryAfterMs("0", START)).toBe(0);
    expect(retryAfterMs("Fri, 27 Nov 2026 10:00:12 GMT", START)).toBe(12_000);
    expect(retryAfterMs("Fri, 27 Nov 2026 09:59:00 GMT", START)).toBe(0);
    expect(retryAfterMs(undefined, START)).toBeUndefined();
    expect(retryAfterMs("soon", START)).toBeUndefined();
    expect(retryAfterMs("-3", START)).toBeUndefined();
  });
});

describe("createApiClient and 429", () => {
  it("gives the Retry-After value of a 429 on the failure", async () => {
    const fake = answers(() => tooMany("7"));
    expect(await client(fake.fetch).get("/rules/1")).toEqual({ ok: false, kind: "http", status: 429, retryAfter: "7" });
  });

  it("gives no Retry-After field when the 429 has no header", async () => {
    const fake = answers(() => tooMany());
    expect(await client(fake.fetch).get("/rules/1")).toEqual({ ok: false, kind: "http", status: 429 });
  });
});

describe("pacedReads", () => {
  it("sends one GET at a time, with a pause of 1 second after each answer", async () => {
    const fake = answers();
    const reads = runReads(client(fake.fetch), { isCurrent: () => true });
    const all = Promise.all([reads.get("/rules/1"), reads.get("/rules/2"), reads.get("/rules/3")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.calls).toHaveLength(2);
    await vi.runAllTimersAsync();
    expect((await all).every((result) => result.ok)).toBe(true);
    expect(fake.calls.map((call) => call.url)).toEqual([1, 2, 3].map((id) => `https://api.dev.schemeserve.com/rules/${id}`));
    expect(fake.times).toEqual([START, START + 1000, START + 2000]);
  });

  it("waits 5 seconds after a 429, sends the same GET again, and gives the 200", async () => {
    const fake = answers(() => tooMany());
    const onWait = vi.fn();
    const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
    const pending = reads.get("/rules/1");
    await vi.advanceTimersByTimeAsync(4999);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect(fake.calls.map((call) => call.url)).toEqual(["https://api.dev.schemeserve.com/rules/1", "https://api.dev.schemeserve.com/rules/1"]);
    expect(onWait).toHaveBeenCalledWith(5000, 1, "rate-limit");
  });

  it("doubles the pause between later reads after each 429, up to 10 seconds", async () => {
    const fake = answers(() => tooMany(), () => tooMany());
    const reads = runReads(client(fake.fetch), { isCurrent: () => true });
    const first = reads.get("/rules/1");
    const second = reads.get("/rules/2");
    await vi.runAllTimersAsync();
    await Promise.all([first, second]);
    // 429, wait 5 s, 429, wait 10 s, 200, then the pause is 4 s.
    expect(fake.times).toEqual([START, START + 5000, START + 15_000, START + 19_000]);
  });

  it("lets a Retry-After header extend the wait, never shorten it", async () => {
    const longer = answers(() => tooMany("8"));
    const onLonger = vi.fn();
    const one = runReads(client(longer.fetch), { isCurrent: () => true, onWait: onLonger });
    const a = one.get("/rules/1");
    await vi.runAllTimersAsync();
    expect((await a).ok).toBe(true);
    expect(onLonger).toHaveBeenCalledWith(8000, 1, "rate-limit");

    const shorter = answers(() => tooMany("2"));
    const onShorter = vi.fn();
    const two = runReads(client(shorter.fetch), { isCurrent: () => true, onWait: onShorter });
    const b = two.get("/rules/1");
    await vi.runAllTimersAsync();
    expect((await b).ok).toBe(true);
    expect(onShorter).toHaveBeenCalledWith(5000, 1, "rate-limit");
  });

  it("reads an HTTP date in the Retry-After header", async () => {
    const fake = answers(() => tooMany("Fri, 27 Nov 2026 10:00:07 GMT"));
    const onWait = vi.fn();
    const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
    const pending = reads.get("/rules/1");
    await vi.runAllTimersAsync();
    expect((await pending).ok).toBe(true);
    expect(onWait).toHaveBeenCalledWith(7000, 1, "rate-limit");
  });

  it("retries 6 times at most, with waits of 5 seconds that double up to 60 seconds, then gives the 429", async () => {
    const fake = fakeFetch(() => tooMany());
    const onWait = vi.fn();
    const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
    const pending = reads.get("/rules/1");
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ ok: false, kind: "http", status: 429 });
    expect(READ_RETRIES).toBe(6);
    expect(fake.calls).toHaveLength(READ_RETRIES + 1);
    expect(onWait.mock.calls).toEqual([
      [5000, 1, "rate-limit"],
      [10_000, 2, "rate-limit"],
      [20_000, 3, "rate-limit"],
      [40_000, 4, "rate-limit"],
      [60_000, 5, "rate-limit"],
      [60_000, 6, "rate-limit"],
    ]);
  });

  it("stops the wait at once when the run is no longer current, and sends nothing more", async () => {
    const fake = fakeFetch(() => tooMany("30"));
    let current = true;
    const reads = runReads(client(fake.fetch), { isCurrent: () => current });
    const pending = reads.get("/rules/1");
    const stopped = expect(pending).rejects.toBeInstanceOf(ReadStoppedError);
    await vi.advanceTimersByTimeAsync(1000);
    current = false;
    await vi.advanceTimersByTimeAsync(500);
    await stopped;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.calls).toHaveLength(1);
  });

  // Slice 14 Task 13: each run of an import or an export has the client of its own job. The queue stays shared.
  it("sends the reads of a run through the client of the run, and keeps one pace for all runs", async () => {
    const fake = answers();
    const session = devSession();
    const queue = pacedReads(createApiClient(session, { fetch: fake.fetch }));
    const jobId = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
    const isCurrent = () => true;
    const own = queue.reads({ isCurrent, api: createApiClient(session, { fetch: fake.fetch, jobId }) });
    const reads = Promise.all([own.get("/schemes/1"), queue.reads({ isCurrent }).get("/schemes/2")]);
    await vi.runAllTimersAsync();
    await reads;
    expect(jobIdsOf(fake.calls)).toEqual([jobId, undefined]);
    expect(fake.times).toEqual([START, START + 1000]);
  });

  it("sends nothing when the run is no longer current before the read", async () => {
    const fake = answers();
    const reads = runReads(client(fake.fetch), { isCurrent: () => false });
    await expect(reads.get("/rules/1")).rejects.toBeInstanceOf(ReadStoppedError);
    expect(fake.calls).toHaveLength(0);
  });

  it("waits 5 seconds after a network failure, such as a failed preflight, sends the same GET again, and gives the 200", async () => {
    let sent = 0;
    const times: number[] = [];
    const fake = fakeFetch(() => {
      times.push(Date.now());
      sent += 1;
      return sent === 1 ? Promise.reject(new TypeError("synthetic")) : json(200, { id: 1 });
    });
    const onWait = vi.fn();
    const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
    const first = reads.get("/datalookups/3?Skip=250000");
    const second = reads.get("/datalookups/4");
    await vi.runAllTimersAsync();
    expect(await first).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect((await second).ok).toBe(true);
    expect(onWait.mock.calls).toEqual([[5000, 1, "unavailable"]]);
    // A failure that is not a 429 does not double the pause: the next read follows after 1 second.
    expect(times).toEqual([START, START + 5000, START + 6000]);
  });

  it("retries a 500, 502, 503, or 504, and gives the 200", async () => {
    for (const status of [500, 502, 503, 504]) {
      const fake = answers(() => json(status, { error: "synthetic" }));
      const onWait = vi.fn();
      const pending = runReads(client(fake.fetch), { isCurrent: () => true, onWait }).get("/rules/1");
      await vi.runAllTimersAsync();
      expect((await pending).ok).toBe(true);
      expect(fake.calls).toHaveLength(2);
      expect(onWait).toHaveBeenCalledWith(5000, 1, "unavailable");
    }
  });

  it("does not retry a 400, 403, or 404", async () => {
    for (const status of [400, 403, 404]) {
      const fake = answers(() => json(status, { error: "synthetic" }));
      expect(await runReads(client(fake.fetch), { isCurrent: () => true }).get("/rules/1")).toEqual({ ok: false, kind: "http", status });
      expect(fake.calls).toHaveLength(1);
    }
  });

  it("retries a network failure 6 times at most, then gives the failure", async () => {
    const fake = fakeFetch(() => Promise.reject(new TypeError("synthetic")));
    const onWait = vi.fn();
    const pending = runReads(client(fake.fetch), { isCurrent: () => true, onWait }).get("/rules/1");
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ ok: false, kind: "network" });
    expect(fake.calls).toHaveLength(READ_RETRIES + 1);
    expect(onWait.mock.calls.map(([ms]) => ms)).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
  });

  it("never sends a write again after a network failure or a 503", async () => {
    for (const fail of [() => Promise.reject(new TypeError("synthetic")), () => json(503, { error: "synthetic" })]) {
      const fake = fakeFetch((url, init) => (init.method === "GET" ? json(200, {}) : fail()));
      const onWait = vi.fn();
      const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
      await reads.get("/rules/1");
      const result = await reads.post("/questionsets/scheme/12/", { name: "A" });
      expect(result.ok).toBe(false);
      expect(fake.calls).toHaveLength(2);
      await vi.runAllTimersAsync();
      expect(fake.calls).toHaveLength(2);
      expect(onWait).not.toHaveBeenCalled();
    }
  });

  it("never queues or sends a write again after a 429", async () => {
    // The allowlist lets each of these routes through (allowlist.ts).
    type Reads = ReturnType<typeof runReads>;
    for (const write of [
      (api: Reads) => api.post("/questionsets/scheme/12/", { name: "A" }),
      (api: Reads) => api.post("/questionsets/scheme/12/", { name: "A" }, { errorBody: true }),
      (api: Reads) => api.post("/quote/12:setstatus", { status: "Live" }, { errorText: true }),
      (api: Reads) => api.put("/datalookups/71", { a: 1 }, { errorText: true }),
    ]) {
      const fake = fakeFetch((url, init) => (init.method === "GET" ? json(200, {}) : tooMany("1")));
      const onWait = vi.fn();
      const reads = runReads(client(fake.fetch), { isCurrent: () => true, onWait });
      // A read holds the queue. The write does not wait for its pause.
      await reads.get("/rules/1");
      const result = await write(reads);
      expect(result).toMatchObject({ ok: false, kind: "http", status: 429 });
      expect(fake.calls).toHaveLength(2);
      await vi.runAllTimersAsync();
      expect(fake.calls).toHaveLength(2);
      expect(onWait).not.toHaveBeenCalled();
    }
  });
});

describe("one queue for each session", () => {
  it("keeps the doubled pause and the full last wait for the next run after a failed run", async () => {
    const fake = fakeFetch((url) => (url.endsWith("/rules/1") ? tooMany() : json(200, { id: 2 })));
    const times: number[] = [];
    const queue = pacedReads(client(async (url, init) => {
      times.push(Date.now());
      return fake.fetch(url, init);
    }));
    const failed = queue.reads({ isCurrent: () => true }).get("/rules/1");
    await vi.runAllTimersAsync();
    expect(await failed).toMatchObject({ ok: false, kind: "http", status: 429 });
    const lastSend = times[times.length - 1];

    const next = queue.reads({ isCurrent: () => true });
    const both = Promise.all([next.get("/rules/2"), next.get("/rules/3")]);
    await vi.runAllTimersAsync();
    expect((await both).every((result) => result.ok)).toBe(true);
    // The last 429 doubled the pause to 10 seconds and set the full wait of 60 seconds.
    expect(times.slice(-2)).toEqual([lastSend + 60_000, lastSend + 70_000]);
  });

  it("makes a new run wait for an open GET of a dropped run, and does not send beside it", async () => {
    const held = deferred<Response>();
    const fake = fakeFetch((url) => (url.endsWith("/rules/1") ? held.promise : json(200, { id: 2 })));
    const queue = pacedReads(client(fake.fetch));
    let first = true;
    const dropped = queue.reads({ isCurrent: () => first }).get("/rules/1");
    const stopped = expect(dropped).rejects.toBeInstanceOf(ReadStoppedError);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.calls).toHaveLength(1);
    first = false;

    const pending = queue.reads({ isCurrent: () => true }).get("/rules/2");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fake.calls).toHaveLength(1);
    held.resolve(json(200, { id: 1 }));
    await stopped;
    await vi.advanceTimersByTimeAsync(999);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: true, status: 200, data: { id: 2 } });
    expect(fake.calls.map((call) => call.url)).toEqual(["https://api.dev.schemeserve.com/rules/1", "https://api.dev.schemeserve.com/rules/2"]);
  });
});

// Slice 13 Task 32: a new queue takes the place of a queue whose GET does not end.
describe("two queues with one pace", () => {
  it("keeps the wait after a 429 for the new queue, also when an old GET ends during the wait", async () => {
    const held = deferred<Response>();
    const sent: [string, number][] = [];
    const api = client((url) => {
      const path = new URL(String(url)).pathname;
      sent.push([path, Date.now() - START]);
      return path === "/rules/1" ? held.promise : Promise.resolve(path === "/rules/2" && sent.length === 2 ? tooMany("60") : json(200, {}));
    });
    const pace = {};
    const old = pacedReads(api, { pace }).reads({ isCurrent: () => true }).get("/rules/1");
    await vi.advanceTimersByTimeAsync(0);
    const next = pacedReads(api, { pace }).reads({ isCurrent: () => true }).get("/rules/2");
    await vi.advanceTimersByTimeAsync(10);
    held.resolve(json(200, {}));
    await old;
    const third = pacedReads(api, { pace }).reads({ isCurrent: () => true }).get("/rules/3");
    await vi.runAllTimersAsync();
    await Promise.all([next, third]);
    expect(sent.map(([path]) => path).slice(0, 2)).toEqual(["/rules/1", "/rules/2"]);
    const later = sent.slice(2);
    expect(later.map(([path]) => path).sort()).toEqual(["/rules/2", "/rules/3"]);
    expect(Math.min(...later.map(([, at]) => at))).toBeGreaterThanOrEqual(60_000);
  });
});
