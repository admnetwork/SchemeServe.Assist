import { describe, expect, it } from "vitest";
import { callFor, portsWith } from "../../test/chat-reads";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { runCall } from "../domain/chat/registry";
import { createApiClient } from "./api";
import { openSession, type Session } from "./session";
import { loggedFetch, sessionLog } from "./session-log";
import { bindToken } from "./token-access";

// What read_session_log says about the lines that the real clients make (slice 13 Task 22). All values are made up.

function devSession(): Session {
  const session: Session = { ...openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 }), signOut: () => {} };
  bindToken(session, () => "t-1");
  return session;
}
const askLog = async (session: Session) => (await runCall(callFor("read_session_log", {}), { environment: "dev" }, { ...portsWith({}), log: () => sessionLog(session) })).text;
const linesOf = (text: string) => text.split("\n").filter((line) => /^\d\d:\d\d:\d\d /.test(line));
const fails = (error: Error): FetchHandler => () => Promise.reject(error);
const RETRY = /try (?:the \w+ )?again|wait a minute/i;

const FAILURES: [string, FetchHandler][] = [
  ...[400, 401, 403, 404, 408, 409, 413, 418, 422, 429, 500, 502, 503, 504].map((status) => [`status ${status}`, () => json(status, {})] as [string, FetchHandler]),
  ["no connection", fails(new TypeError("made-up"))],
  ["no answer in time", fails(new DOMException("made-up", "TimeoutError"))],
  ["an answer that is not JSON", () => new Response("<html>", { status: 200 })],
];

describe("a write that went out and failed", () => {
  it.each(FAILURES)("says after %s that the page has the result, and never to try again", async (_label, handler) => {
    const session = devSession();
    await createApiClient(session, { fetch: fakeFetch(handler).fetch }).post("/questionsets/scheme/12/", {});
    const [line] = linesOf(await askLog(session));
    expect(line).toContain("write, sent, POST /questionsets/scheme/{id}");
    expect(line).toContain("SchemeServe can have applied this write, or a part of it. The page shows the result. The person must read the record again before another Confirm.");
    expect(line).not.toMatch(RETRY);
  });

  it.each(FAILURES)("does not ask for another validation check after %s", async (_label, handler) => {
    const session = devSession();
    await createApiClient(session, { fetch: fakeFetch(handler).fetch }).post("/quote/0f8fad5b-d9cb-469f-a165-70867728950e:validate-all", {});
    const [line] = linesOf(await askLog(session));
    expect(line).toContain("check, sent,");
    expect(line).toContain("Each check stores a copy of the request in SchemeServe.");
    expect(line).not.toMatch(RETRY);
  });
});

describe("a read that failed", () => {
  const reads = async (writes: boolean) => {
    const session = devSession();
    const api = createApiClient(session, { fetch: fakeFetch((_url, init) => (init.method === "GET" ? json(500, {}) : json(200, {}))).fetch });
    if (writes) await api.post("/questionsets/scheme/12/", {});
    await api.get("/questionsets/scheme/12/saved");
    return linesOf(await askLog(session)).at(-1);
  };

  it("names the read as the thing to try again", async () => {
    expect(await reads(false)).toMatch(/The person can try the read again\./);
    expect(await reads(false)).not.toContain("Confirm");
  });

  it("speaks of the record when a write ran before it", async () => {
    expect(await reads(true)).toMatch(/The person can try the read again\..*The person must read the record again before another Confirm\./);
  });
});

describe("a read that failed after a write", () => {
  it.each(FAILURES)("speaks of the record after %s", async (_label, handler) => {
    const session = devSession();
    const api = createApiClient(session, { fetch: fakeFetch((url, init) => (init.method === "GET" ? handler(url, init) : json(200, {}))).fetch });
    await api.post("/questionsets/scheme/12:publish", {});
    await api.get("/questionsets/scheme/12/published");
    const line = linesOf(await askLog(session)).find((text) => text.includes(" read, "));
    expect(line).toContain("A write ran before this. The person must read the record again before another Confirm.");
    expect(line).not.toMatch(/try again/i);
  });
});

describe("a call of the Assist server with two lines", () => {
  it.each([
    [413, "too_large", /conversation is too large/],
    [429, "rate_limited", /wait a minute/],
    [401, "unauthenticated", /sign in again/],
  ])("gives one next act for status %s", async (status, error, next) => {
    const session = devSession();
    const send = loggedFetch(session, fakeFetch(() => json(status, { error })).fetch, { stage: "chat" });
    await (await send("/apps/assist/api/chat", { method: "POST" })).json();
    const text = await askLog(session);
    const lines = linesOf(text);
    expect(lines).toHaveLength(2);
    expect(lines[0]).not.toContain("Next:");
    expect(lines[1]).toMatch(next);
    expect(text.match(/Next:/g)).toHaveLength(1);
  });
});
