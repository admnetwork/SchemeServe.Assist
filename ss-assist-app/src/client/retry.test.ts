import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { READ_TRIES, retryAfterMs, retryReads } from "./retry";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// SchemeServe returns 429 on a burst of reads. retryReads waits and sends the same GET again. It never sends a write
// again. Synthetic data only.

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

// A fake fetch that gives each answer in turn, then 200.
function answers(...list: (() => Response)[]) {
  let index = 0;
  return fakeFetch(() => (index < list.length ? list[index++]() : json(200, { id: 1 })));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-27T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("retryAfterMs", () => {
  it("reads seconds and an HTTP date, and gives undefined for other text", () => {
    const now = Date.parse("2026-11-27T10:00:00Z");
    expect(retryAfterMs("5", now)).toBe(5000);
    expect(retryAfterMs("0", now)).toBe(0);
    expect(retryAfterMs("Fri, 27 Nov 2026 10:00:12 GMT", now)).toBe(12_000);
    expect(retryAfterMs("Fri, 27 Nov 2026 09:59:00 GMT", now)).toBe(0);
    expect(retryAfterMs(undefined, now)).toBeUndefined();
    expect(retryAfterMs("soon", now)).toBeUndefined();
    expect(retryAfterMs("-3", now)).toBeUndefined();
  });
});

describe("createApiClient and 429", () => {
  it("gives the Retry-After value of a 429 on the failure", async () => {
    const fake = answers(() => tooMany("7"));
    const api = createApiClient(devSession(), { fetch: fake.fetch });
    expect(await api.get("/rules/1")).toEqual({ ok: false, kind: "http", status: 429, retryAfter: "7" });
  });

  it("gives no Retry-After field when the 429 has no header", async () => {
    const fake = answers(() => tooMany());
    const api = createApiClient(devSession(), { fetch: fake.fetch });
    expect(await api.get("/rules/1")).toEqual({ ok: false, kind: "http", status: 429 });
  });
});

describe("retryReads", () => {
  it("waits after a 429, sends the same GET again, and gives the 200", async () => {
    const fake = answers(() => tooMany());
    const onWait = vi.fn();
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true, onWait });
    expect(reads.limited()).toBe(false);
    const pending = reads.api.get("/rules/1");
    await vi.advanceTimersByTimeAsync(999);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect(fake.calls.map((call) => call.url)).toEqual(["https://api.dev.schemeserve.com/rules/1", "https://api.dev.schemeserve.com/rules/1"]);
    expect(onWait).toHaveBeenCalledWith(1000);
    expect(reads.limited()).toBe(true);
  });

  it("waits for the seconds of the Retry-After header", async () => {
    const fake = answers(() => tooMany("5"));
    const onWait = vi.fn();
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true, onWait });
    const pending = reads.api.get("/rules/1");
    await vi.advanceTimersByTimeAsync(4999);
    expect(fake.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).ok).toBe(true);
    expect(fake.calls).toHaveLength(2);
    expect(onWait).toHaveBeenCalledWith(5000);
  });

  it("waits for an HTTP date in the Retry-After header", async () => {
    const fake = answers(() => tooMany("Fri, 27 Nov 2026 10:00:03 GMT"));
    const onWait = vi.fn();
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true, onWait });
    const pending = reads.api.get("/rules/1");
    await vi.runAllTimersAsync();
    expect((await pending).ok).toBe(true);
    expect(onWait).toHaveBeenCalledWith(3000);
  });

  it("doubles the wait up to 30 seconds without a header, and stops after the last try with the 429", async () => {
    const fake = fakeFetch(() => tooMany());
    const onWait = vi.fn();
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true, onWait });
    const pending = reads.api.get("/rules/1");
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ ok: false, kind: "http", status: 429 });
    expect(fake.calls).toHaveLength(READ_TRIES);
    expect(onWait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
  });

  it("stops the wait at once when the run is no longer current, and sends nothing more", async () => {
    const fake = fakeFetch(() => tooMany("30"));
    let current = true;
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => current });
    const pending = reads.api.get("/rules/1");
    await vi.advanceTimersByTimeAsync(1000);
    current = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ ok: false, kind: "http", status: 429 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.calls).toHaveLength(1);
  });

  it("does not retry other failures", async () => {
    const fake = answers(() => json(503, { error: "synthetic" }));
    const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true });
    expect(await reads.api.get("/rules/1")).toEqual({ ok: false, kind: "http", status: 503 });
    expect(fake.calls).toHaveLength(1);
    expect(reads.limited()).toBe(false);
  });

  it("never sends a write again after a 429", async () => {
    // The allowlist lets only these POST routes through (allowlist.ts). PUT, PATCH, and DELETE are never sent.
    type Reads = ReturnType<typeof retryReads>["api"];
    for (const write of [
      (api: Reads) => api.post("/questionsets/scheme/12/", { name: "A" }),
      (api: Reads) => api.post("/questionsets/scheme/12/", { name: "A" }, { errorBody: true }),
      (api: Reads) => api.post("/quote/12:setstatus", { status: "Live" }, { errorText: true }),
    ]) {
      const fake = fakeFetch(() => tooMany("1"));
      const onWait = vi.fn();
      const reads = retryReads(createApiClient(devSession(), { fetch: fake.fetch }), { isCurrent: () => true, onWait });
      const pending = write(reads.api);
      await vi.runAllTimersAsync();
      expect(await pending).toMatchObject({ ok: false, kind: "http", status: 429 });
      expect(fake.calls).toHaveLength(1);
      expect(onWait).not.toHaveBeenCalled();
    }
  });
});
