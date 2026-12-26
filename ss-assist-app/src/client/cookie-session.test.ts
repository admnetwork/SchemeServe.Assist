import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, fakeStorage, header, json } from "../../test/fake-fetch";
import { base64Url } from "../../test/jwt";
import { createApiClient } from "./api";
import {
  nextSessionCheck,
  openCookieSession,
  SESSION_ENDED_MESSAGE,
  sessionTime,
  sessionWarningText,
  timeLeftText,
  type CookieSession,
} from "./cookie-session";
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

  it("gives a session that is not read-only on a live host, and refuses a call that is not in the write list", async () => {
    const session = opened(`ss_access=${fakeAccessToken()}`, "acme.schemeserve.com");
    expect(session.identity.environment).toBe("live");
    expect(session.identity.readOnly).toBe(false);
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
    expect(SESSION_ENDED_MESSAGE).toBe("Your SchemeServe session has ended. Sign in to SchemeServe, then reload Assist.");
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

describe("session expiry", () => {
  const START = Date.UTC(2026, 11, 4, 9, 0, 0);
  const exp = (secondsFromStart: number) => Math.floor(START / 1000) + secondsFromStart;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the exp claim of the token as the expiry in milliseconds", () => {
    const session = opened(`ss_access=${fakeAccessToken({ exp: exp(1800) })}`);
    expect(session.expiresAt()).toBe(START + 1800 * 1000);
  });

  it.each([
    ["no exp claim", {}],
    ["a text exp claim", { exp: String(exp(1800)) }],
    ["a null exp claim", { exp: null }],
    ["an exp claim of zero", { exp: 0 }],
  ])("gives no expiry, no time left, and no warning for %s", (_name, claims) => {
    const session = opened(`ss_access=${fakeAccessToken(claims)}`);
    expect(session.expiresAt()).toBeUndefined();
    expect(sessionTime(session.expiresAt(), Date.now())).toBeUndefined();
    expect(nextSessionCheck(session.expiresAt(), Date.now())).toBeUndefined();
  });

  it("gives no expiry after sign-out", () => {
    const session = opened(`ss_access=${fakeAccessToken({ exp: exp(1800) })}`);
    session.signOut();
    expect(session.expiresAt()).toBeUndefined();
  });

  it("counts down the time left with the clock and warns from 5 minutes before the end", () => {
    const session = opened(`ss_access=${fakeAccessToken({ exp: exp(1800) })}`);
    const at = () => sessionTime(session.expiresAt(), Date.now());
    expect(at()).toEqual({ minutes: 30, warn: false });
    vi.advanceTimersByTime(24 * 60 * 1000 + 59 * 1000);
    expect(at()).toEqual({ minutes: 6, warn: false });
    vi.advanceTimersByTime(1000);
    expect(at()).toEqual({ minutes: 5, warn: true });
    vi.advanceTimersByTime(4 * 60 * 1000 + 30 * 1000);
    expect(at()).toEqual({ minutes: 1, warn: true });
    vi.advanceTimersByTime(30 * 1000);
    expect(at()).toEqual({ minutes: 0, warn: true });
    vi.advanceTimersByTime(60 * 1000);
    expect(at()).toEqual({ minutes: 0, warn: true });
  });

  it("checks again each 30 seconds, and at the warning time when it comes first", () => {
    const expiresAt = START + 1800 * 1000;
    expect(nextSessionCheck(expiresAt, START)).toBe(30 * 1000);
    expect(nextSessionCheck(expiresAt, expiresAt - 5 * 60 * 1000 - 10 * 1000)).toBe(10 * 1000);
    expect(nextSessionCheck(expiresAt, expiresAt - 5 * 60 * 1000)).toBe(30 * 1000);
    expect(nextSessionCheck(expiresAt, expiresAt - 10 * 1000)).toBe(10 * 1000);
    expect(nextSessionCheck(expiresAt, expiresAt)).toBeUndefined();
  });

  it("gives the text of the time left and of the warning", () => {
    expect(timeLeftText({ minutes: 30, warn: false })).toBe("Session: 30 min left");
    expect(timeLeftText({ minutes: 0, warn: true })).toBe("Session: ended");
    expect(sessionWarningText({ minutes: 5, warn: true })).toBe(
      "Your SchemeServe session ends in 5 min. To keep the session, use SchemeServe in the other tab.",
    );
    expect(sessionWarningText({ minutes: 1, warn: true })).toBe(
      "Your SchemeServe session ends in 1 min. To keep the session, use SchemeServe in the other tab.",
    );
    expect(sessionWarningText({ minutes: 0, warn: true })).toBe(SESSION_ENDED_MESSAGE);
  });
});

describe("read the cookie again", () => {
  const START = Date.UTC(2026, 11, 4, 9, 0, 0);
  const exp = (secondsFromStart: number) => Math.floor(START / 1000) + secondsFromStart;

  // A page with a cookie that a test can change, as another SchemeServe tab does.
  function page(cookie: string) {
    const jar = { cookie };
    return {
      jar,
      page: {
        get cookie() {
          return jar.cookie;
        },
        hostname: HOST,
      },
    };
  }

  function openedOn(p: ReturnType<typeof page>["page"]): CookieSession {
    const result = openCookieSession(p);
    if (!result.ok) throw new Error(`no session: ${result.kind}`);
    return result.session;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("at a check", () => {
    it("swaps in a new valid token for the same user, with its expiry", () => {
      const first = fakeAccessToken({ exp: exp(60) });
      const second = fakeAccessToken({ exp: exp(1800) });
      const { jar, page: p } = page(`ss_access=${first}`);
      const session = openedOn(p);
      expect(session.checkCookie()).toBe("kept");
      jar.cookie = `theme=dark; ss_access=${second}`;
      expect(session.checkCookie()).toBe("changed");
      expect(tokenOf(session)).toBe(second);
      expect(session.expiresAt()).toBe(START + 1800 * 1000);
      expect(session.current()).toBe(session.identity);
    });

    it("keeps the token when the cookie holds the same token", () => {
      const token = fakeAccessToken({ exp: exp(60) });
      const session = openedOn(page(`ss_access=${token}`).page);
      expect(session.checkCookie()).toBe("kept");
      expect(tokenOf(session)).toBe(token);
    });

    it.each([
      ["an empty ss_access value", () => "ss_access=; theme=dark"],
      ["two ss_access entries", () => `ss_access=${fakeAccessToken({ exp: exp(1800) })}; ss_access=${fakeAccessToken({ exp: exp(1900) })}`],
      ["a token with no exp claim", () => `ss_access=${fakeAccessToken()}`],
      ["a token with a text exp claim", () => `ss_access=${fakeAccessToken({ exp: String(exp(1800)) })}`],
      ["an expired token", () => `ss_access=${fakeAccessToken({ exp: exp(-1) })}`],
      ["a token with no UserId", () => `ss_access=${rawToken({ MasterAccountId: "7", exp: exp(1800) })}`],
      ["a value that does not decode", () => "ss_access=abc.def"],
    ])("keeps the token and its expiry for %s", (_name, cookie) => {
      const token = fakeAccessToken({ exp: exp(60) });
      const { jar, page: p } = page(`ss_access=${token}`);
      const session = openedOn(p);
      jar.cookie = cookie();
      expect(session.checkCookie()).toBe("kept");
      expect(tokenOf(session)).toBe(token);
      expect(session.expiresAt()).toBe(START + 60 * 1000);
      expect(session.current()).toBe(session.identity);
    });

    it.each([
      ["another user", { UserId: "43" }],
      ["another account", { MasterAccountId: "8" }],
      ["no Assist group", { AccessGroup: "Underwriters" }],
      ["another access group", { AccessGroup: "AdmSuperUsers" }],
      ["no access group", { AccessGroup: undefined }],
    ])("ends the session for a valid token of %s", (_name, claims) => {
      const { jar, page: p } = page(`ss_access=${fakeAccessToken({ exp: exp(60) })}`);
      const session = openedOn(p);
      jar.cookie = `ss_access=${fakeAccessToken({ exp: exp(1800), ...claims })}`;
      expect(session.checkCookie()).toBe("ended");
      expect(session.current()).toBeUndefined();
      expect(tokenOf(session)).toBeUndefined();
    });

    it.each(["", "theme=dark", "xss_access=abc"])("ends the session when the cookie %j has no ss_access entry", (cookie) => {
      const { jar, page: p } = page(`ss_access=${fakeAccessToken({ exp: exp(60) })}`);
      const session = openedOn(p);
      jar.cookie = cookie;
      expect(session.checkCookie()).toBe("ended");
      expect(session.current()).toBeUndefined();
      expect(tokenOf(session)).toBeUndefined();
    });

    it("gives ended after sign-out and reads no new token", () => {
      const { jar, page: p } = page(`ss_access=${fakeAccessToken({ exp: exp(60) })}`);
      const session = openedOn(p);
      session.signOut();
      jar.cookie = `ss_access=${fakeAccessToken({ exp: exp(1800) })}`;
      expect(session.checkCookie()).toBe("ended");
      expect(tokenOf(session)).toBeUndefined();
    });
  });

  describe("on a 401", () => {
    it("sends a GET once more with a new token for the same user", async () => {
      const first = fakeAccessToken({ exp: exp(60) });
      const second = fakeAccessToken({ exp: exp(1800) });
      const { jar, page: p } = page(`ss_access=${first}`);
      const session = openedOn(p);
      const fake = fakeFetch((_url, init) => {
        if (header(init, "authorization") === `Bearer ${first}`) {
          jar.cookie = `ss_access=${second}`;
          return json(401, {});
        }
        return json(200, { Username: "nic" });
      });
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await api.get("/users/self")).toEqual({ ok: true, status: 200, data: { Username: "nic" } });
      expect(fake.calls).toHaveLength(2);
      expect(header(fake.calls[1].init, "authorization")).toBe(`Bearer ${second}`);
      expect(session.expiresAt()).toBe(START + 1800 * 1000);
      expect(session.current()).toBe(session.identity);
    });

    it("sends the GET only once more when the second answer is also 401", async () => {
      const { jar, page: p } = page(`ss_access=${fakeAccessToken({ exp: exp(60) })}`);
      const session = openedOn(p);
      const fake = fakeFetch(() => {
        jar.cookie = `ss_access=${fakeAccessToken({ exp: exp(1800 + fake.calls.length) })}`;
        return json(401, {});
      });
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await api.get("/users/self")).toEqual({ ok: false, kind: "session-ended", status: 401 });
      expect(fake.calls).toHaveLength(2);
      expect(session.current()).toBeUndefined();
      expect(tokenOf(session)).toBeUndefined();
    });

    it("sends the GET once more with the new token when a check swaps it in before the 401 comes back", async () => {
      const first = fakeAccessToken({ exp: exp(60) });
      const second = fakeAccessToken({ exp: exp(1800) });
      const { jar, page: p } = page(`ss_access=${first}`);
      const session = openedOn(p);
      const fake = fakeFetch((_url, init) => {
        if (header(init, "authorization") !== `Bearer ${first}`) return json(200, { Username: "nic" });
        jar.cookie = `ss_access=${second}`;
        expect(session.checkCookie()).toBe("changed");
        return json(401, {});
      });
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await api.get("/users/self")).toEqual({ ok: true, status: 200, data: { Username: "nic" } });
      expect(fake.calls.map((call) => header(call.init, "authorization"))).toEqual([`Bearer ${first}`, `Bearer ${second}`]);
    });

    // The allowlist lets each of these routes through on dev (allowlist.ts).
    it.each([
      ["a save", (api: ReturnType<typeof createApiClient>) => api.post("/questionsets/scheme/1/", { a: 1 }, { errorBody: true })],
      ["a status write", (api: ReturnType<typeof createApiClient>) => api.post("/quote/900003:setstatus", { status: "Draft" }, { errorText: true })],
      ["a save of the notes", (api: ReturnType<typeof createApiClient>) => api.put("/datalookups/71", { a: 1 }, { errorText: true })],
    ])("never sends %s again, and keeps the new token for later calls", async (_name, write) => {
      const first = fakeAccessToken({ exp: exp(60) });
      const second = fakeAccessToken({ exp: exp(1800) });
      const { jar, page: p } = page(`ss_access=${first}`);
      const session = openedOn(p);
      const fake = fakeFetch(() => {
        jar.cookie = `ss_access=${second}`;
        return json(401, {});
      });
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await write(api)).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
      expect(fake.calls).toHaveLength(1);
      expect(tokenOf(session)).toBe(second);
      expect(session.current()).toBe(session.identity);
    });

    it("ends the session on a write 401 when the cookie holds no new token, and sends it once", async () => {
      const session = openedOn(page(`ss_access=${fakeAccessToken({ exp: exp(60) })}`).page);
      const fake = fakeFetch(() => json(401, {}));
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await api.post("/questionsets/scheme/1/", { a: 1 })).toEqual({ ok: false, kind: "session-ended", status: 401 });
      expect(fake.calls).toHaveLength(1);
      expect(session.current()).toBeUndefined();
    });

    it.each([
      ["the same token", (token: string) => `ss_access=${token}`],
      ["no ss_access entry", () => "theme=dark"],
      ["an expired token", () => `ss_access=${fakeAccessToken({ exp: exp(-1) })}`],
      ["a token with no exp claim", () => `ss_access=${fakeAccessToken()}`],
      ["a token of another user", () => `ss_access=${fakeAccessToken({ exp: exp(1800), UserId: "43" })}`],
      ["a token of another account", () => `ss_access=${fakeAccessToken({ exp: exp(1800), MasterAccountId: "8" })}`],
      ["a token with no Assist group", () => `ss_access=${fakeAccessToken({ exp: exp(1800), AccessGroup: "Underwriters" })}`],
      ["a token of another access group", () => `ss_access=${fakeAccessToken({ exp: exp(1800), AccessGroup: "AdmSuperUsers" })}`],
    ])("ends the session and sends the GET once for %s", async (_name, cookie) => {
      const token = fakeAccessToken({ exp: exp(60) });
      const { jar, page: p } = page(`ss_access=${token}`);
      const session = openedOn(p);
      const fake = fakeFetch(() => {
        jar.cookie = cookie(token);
        return json(401, {});
      });
      const api = createApiClient(session, { fetch: fake.fetch });
      expect(await api.get("/users/self")).toEqual({ ok: false, kind: "session-ended", status: 401 });
      expect(fake.calls).toHaveLength(1);
      expect(session.current()).toBeUndefined();
      expect(tokenOf(session)).toBeUndefined();
    });
  });
});
