import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, header, json, tokenResponse } from "../../test/fake-fetch";
import { createApiClient, RawFile, WRITE_TIMEOUT_MS } from "./api";
import { signIn } from "./auth";
import { tokenOf } from "./token-access";

// The early refresh before a write. On 2026-12-30 an import to dev stopped at rule 20, because the access token expired
// during the run. The client never sends a write twice, so it must get a new token before the old one expires.

const MINUTE = 60_000;
const LIFETIME = 15 * MINUTE;
const PATH = "/questionsets/scheme/1/";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

type ServerOptions = {
  // The clock of SchemeServe minus the clock of the browser.
  ahead?: number;
  // Extra claims of a token. Core writes exp only.
  claims?: (issuedAt: number) => Record<string, unknown>;
  // The answer to a refresh, in place of a new token.
  onRefresh?: () => Response | Promise<Response> | undefined;
};

// A SchemeServe that gives tokens of 15 minutes and refuses an expired token, with no extra time.
async function server({ ahead = 0, claims = () => ({}), onRefresh = () => undefined }: ServerOptions = {}) {
  let n = 0;
  const expiries = new Map<string, number>();
  const issue = () => {
    const now = Date.now() + ahead;
    const expiry = now + LIFETIME;
    const token = fakeAccessToken({ n: ++n, exp: Math.floor(expiry / 1000), ...claims(Math.floor(now / 1000)) });
    expiries.set(`Bearer ${token}`, expiry);
    return tokenResponse(token, `refresh-${n}`);
  };
  const fake = fakeFetch(async (url, init) => {
    if (url.endsWith("/auth/token")) return issue();
    if (url.endsWith("/auth/refresh")) return (await onRefresh()) ?? issue();
    return (expiries.get(header(init, "authorization") ?? "") ?? 0) > Date.now() + ahead ? json(200, {}) : json(401, {});
  });
  const signed = await signIn({ environment: "dev", username: "nic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
  if (!signed.ok) throw new Error(`sign-in failed: ${signed.kind}`);
  const count = (end: string) => fake.calls.filter(({ url }) => url.endsWith(end)).length;
  return { session: signed.session, api: createApiClient(signed.session, { fetch: fake.fetch }), refreshes: () => count("/auth/refresh"), writes: () => count(PATH) };
}

// One write each 20 seconds for 40 minutes. Gives the result of each write that failed.
async function longRun(api: ReturnType<typeof createApiClient>) {
  const failed: unknown[] = [];
  for (let at = 0; at < 120; at += 1) {
    const result = await api.post(PATH, { at });
    if (!result.ok) failed.push(result);
    vi.advanceTimersByTime(20_000);
  }
  return failed;
}

describe("the early refresh before a write", () => {
  it.each<[string, ServerOptions]>([
    ["the clocks agree", {}],
    ["the browser clock is 5 minutes slow", { ahead: 5 * MINUTE }],
    ["the browser clock is 5 minutes fast", { ahead: -5 * MINUTE }],
    ["the browser clock is 2 hours fast", { ahead: -120 * MINUTE }],
    ["the token has an iat claim and the browser clock is slow", { ahead: 5 * MINUTE, claims: (iat) => ({ iat }) }],
    ["the token has an nbf claim and the browser clock is fast", { ahead: -5 * MINUTE, claims: (nbf) => ({ nbf }) }],
  ])("gives a run of 40 minutes no 401 and sends each write once, when %s", async (_name, options) => {
    const { api, writes, refreshes } = await server(options);
    expect(await longRun(api)).toEqual([]);
    expect(writes()).toBe(120);
    expect(refreshes()).toBeGreaterThanOrEqual(2);
  });

  it("uses the lifetime of the iat claim, so a fast browser clock gives no extra refresh", async () => {
    const { api, refreshes } = await server({ ahead: -10 * MINUTE, claims: (iat) => ({ iat }) });
    vi.advanceTimersByTime(11 * MINUTE);
    await api.post(PATH, {});
    expect(refreshes()).toBe(0);
    vi.advanceTimersByTime(MINUTE);
    await api.post(PATH, {});
    expect(refreshes()).toBe(1);
  });

  it("refreshes only when less than the write time limit and 1 minute are left", async () => {
    const { api, refreshes } = await server();
    vi.advanceTimersByTime(LIFETIME - WRITE_TIMEOUT_MS - MINUTE - 1000);
    await api.post(PATH, {});
    expect(refreshes()).toBe(0);
    vi.advanceTimersByTime(1000);
    await api.post(PATH, {});
    expect(refreshes()).toBe(1);
  });

  it("refreshes earlier for an upload with a longer time limit", async () => {
    const { api, refreshes } = await server();
    vi.advanceTimersByTime(5 * MINUTE);
    await api.post("/fileuploads/upload", new RawFile("a.json", new Blob(["[]"]), 10 * MINUTE));
    expect(refreshes()).toBe(1);
  });

  it("runs one refresh for several writes at the same time", async () => {
    const { api, refreshes, writes } = await server();
    vi.advanceTimersByTime(14 * MINUTE);
    const results = await Promise.all([1, 2, 3, 4].map((at) => api.post(PATH, { at })));
    expect(results.map(({ ok }) => ok)).toEqual([true, true, true, true]);
    expect(refreshes()).toBe(1);
    expect(writes()).toBe(4);
  });

  it("does not refresh before a GET", async () => {
    const { api, refreshes } = await server();
    vi.advanceTimersByTime(14 * MINUTE);
    expect((await api.get("/users/self")).ok).toBe(true);
    expect(refreshes()).toBe(0);
  });

  it.each<[string, () => Response]>([
    ["the network", () => { throw new TypeError("Failed to fetch"); }],
    ["a status 500", () => json(500, {})],
  ])("keeps the session and sends the write with the current token, when the refresh fails because of %s", async (_name, onRefresh) => {
    const { api, session, writes, refreshes } = await server({ onRefresh });
    const before = tokenOf(session);
    vi.advanceTimersByTime(14 * MINUTE);
    expect((await api.post(PATH, {})).ok).toBe(true);
    expect([refreshes(), writes()]).toEqual([1, 1]);
    expect(session.current()).toBeDefined();
    expect(tokenOf(session)).toBe(before);
  });

  it("ends the session and does not send the write, when SchemeServe refuses the refresh", async () => {
    const { api, session, writes } = await server({ onRefresh: () => json(401, {}) });
    vi.advanceTimersByTime(14 * MINUTE);
    expect(await api.post(PATH, {})).toEqual({ ok: false, kind: "signed-out" });
    expect(writes()).toBe(0);
    expect(session.current()).toBeUndefined();
  });

  it("does not send the write when the person signs out during the refresh", async () => {
    const gate = deferred<Response>();
    const { api, session, writes } = await server({ onRefresh: () => gate.promise });
    vi.advanceTimersByTime(14 * MINUTE);
    const write = api.post(PATH, {});
    session.signOut();
    gate.resolve(tokenResponse());
    expect(await write).toEqual({ ok: false, kind: "signed-out" });
    expect(writes()).toBe(0);
  });
});
