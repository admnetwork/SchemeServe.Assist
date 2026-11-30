import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, fakeStorage, header, json } from "../../test/fake-fetch";
import { base64Url } from "../../test/jwt";
import { createApiClient } from "./api";
import { openCookieSession, SESSION_ENDED_MESSAGE, type CookieSession } from "./cookie-session";
import { tokenOf } from "./token-access";

const HOST = "acme.dev.schemeserve.com";

function opened(cookie: string, hostname = HOST): CookieSession {
  const result = openCookieSession({ cookie, hostname });
  if (!result.ok) throw new Error(`no session: ${result.kind}`);
  return result.session;
}

// A token with only the given payload, with no default claims.
function rawToken(payload: Record<string, unknown>): string {
  return `${base64Url(JSON.stringify({ alg: "RS512", typ: "JWT" }))}.${base64Url(JSON.stringify(payload))}.c2ln`;
}

describe("openCookieSession", () => {
  it("opens a session for the environment of the hostname, with the ids from the token", () => {
    const session = opened(`theme=dark; ss_access=${fakeAccessToken()}`);
    expect(session.identity).toMatchObject({
      mode: "cookie",
      environment: "dev",
      base: "https://api.dev.schemeserve.com",
      accountId: 7,
      userId: 42,
      readOnly: false,
      accessGroup: "Administrators",
    });
    expect(session.current()).toBe(session.identity);
    expect("refresh" in session).toBe(false);
  });

  it.each(["localhost", "evil.example.com", "acme.dev.schemeserve.com.evil.test", "dev.schemeserve.com", ""])(
    "gives no session for the unknown host %j and sends no call",
    (hostname) => {
      const result = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname });
      expect(result).toEqual({ ok: false, kind: "unknown-host" });
    },
  );

  it("gives a read-only session on a live host and refuses a non-GET call", async () => {
    const session = opened(`ss_access=${fakeAccessToken()}`, "acme.schemeserve.com");
    expect(session.identity.environment).toBe("live");
    expect(session.identity.readOnly).toBe(true);
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.post("/schemes/9/questions", { a: 1 })).toEqual({ ok: false, kind: "read-only" });
    expect(await api.delete("/schemes/9")).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses two ss_access entries", () => {
    const cookie = `ss_access=${fakeAccessToken()}; ss_access=${fakeAccessToken({ UserId: "43" })}`;
    expect(openCookieSession({ cookie, hostname: HOST })).toEqual({ ok: false, kind: "no-cookie" });
  });

  it("refuses two ss_access entries with the same value", () => {
    const token = fakeAccessToken();
    expect(openCookieSession({ cookie: `ss_access=${token};ss_access=${token}`, hostname: HOST })).toEqual({
      ok: false,
      kind: "no-cookie",
    });
  });

  it("ignores a cookie with a name that only ends in ss_access", () => {
    const token = fakeAccessToken();
    const session = opened(`xss_access=${fakeAccessToken({ UserId: "99" })}; ss_access=${token}`);
    expect(session.identity.userId).toBe(42);
    expect(tokenOf(session)).toBe(token);
    expect(openCookieSession({ cookie: `xss_access=${token}`, hostname: HOST })).toEqual({ ok: false, kind: "no-cookie" });
  });

  it.each(["", "theme=dark", "ss_access=", "ss_access=; theme=dark", "ss_access"])(
    "refuses the cookie %j with no ss_access value",
    (cookie) => {
      expect(openCookieSession({ cookie, hostname: HOST })).toEqual({ ok: false, kind: "no-cookie" });
    },
  );

  it.each([
    ["no UserId", rawToken({ MasterAccountId: "7" })],
    ["no MasterAccountId", rawToken({ UserId: "42" })],
    ["a numeric UserId", rawToken({ UserId: 42, MasterAccountId: "7" })],
    ["a zero MasterAccountId", rawToken({ UserId: "42", MasterAccountId: "0" })],
    ["a UserId out of range", rawToken({ UserId: "2147483648", MasterAccountId: "7" })],
    ["a payload that is not JSON", `${base64Url("{}")}.${base64Url("not json")}.c2ln`],
    ["a value with two parts", "abc.def"],
  ])("refuses a token with %s", (_name, token) => {
    expect(openCookieSession({ cookie: `ss_access=${token}`, hostname: HOST })).toEqual({ ok: false, kind: "bad-token" });
  });

  it("exposes no token through keys, JSON, or a method result", () => {
    const token = fakeAccessToken({ marker: "cookie-marker" });
    const session = opened(`ss_access=${token}`);
    const values = [
      JSON.stringify(session),
      JSON.stringify(Object.keys(session)),
      JSON.stringify(session.identity),
      JSON.stringify(session.current()),
    ];
    for (const key of Object.keys(session) as (keyof typeof session)[]) {
      const value = session[key];
      if (typeof value === "function" && value.length === 0 && key !== "signOut") {
        values.push(JSON.stringify((value as () => unknown).call(session) ?? null));
      }
    }
    for (const text of values) expect(text).not.toContain("cookie-marker");
    expect(tokenOf(session)).toBe(token);
  });
});

describe("cookie session calls", () => {
  it("sends the cookie value as the bearer token", async () => {
    const token = fakeAccessToken();
    const session = opened(`ss_access=${token}`);
    const fake = fakeFetch(() => json(200, { Username: "nic" }));
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: true, status: 200, data: { Username: "nic" } });
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/users/self");
    expect(header(fake.calls[0].init, "authorization")).toBe(`Bearer ${token}`);
  });

  it("ends the session on a 401 and does not refresh", async () => {
    const session = opened(`ss_access=${fakeAccessToken()}`);
    const fake = fakeFetch(() => json(401, {}));
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "session-ended", status: 401 });
    expect(fake.calls).toHaveLength(1);
    expect(session.current()).toBeUndefined();
    expect(tokenOf(session)).toBeUndefined();
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "signed-out" });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls.some((call) => call.url.includes("/auth/"))).toBe(false);
  });

  it("has one message for the ended session", () => {
    expect(SESSION_ENDED_MESSAGE).toBe("Your SchemeServe session has ended. Sign in to SchemeServe again.");
  });
});

describe("browser storage in cookie mode", () => {
  let local: ReturnType<typeof fakeStorage>;
  let sessionStore: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    local = fakeStorage();
    sessionStore = fakeStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", sessionStore);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays empty through open, a call, a 401, and sign-out", async () => {
    const session = opened(`ss_access=${fakeAccessToken()}`);
    let status = 200;
    const api = createApiClient(session, { fetch: async () => json(status, {}) });
    await api.get("/users/self");
    status = 401;
    await api.get("/users/self");
    session.signOut();
    expect(local.length).toBe(0);
    expect(sessionStore.length).toBe(0);
    expect(local.writes).toEqual([]);
    expect(sessionStore.writes).toEqual([]);
  });
});
