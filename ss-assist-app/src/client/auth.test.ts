import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deferred,
  fakeAccessToken,
  fakeFetch,
  fakeStorage,
  header,
  json,
  tokenResponse,
} from "../../test/fake-fetch";
import { signIn, type SignInInput } from "./auth";
import { createApiClient } from "./api";
import { tokenOf } from "./token-access";

const PASSWORD = "pw-Zq8!unique-marker";

function input(overrides: Partial<SignInInput> = {}): SignInInput {
  return { environment: "dev", username: "nic", password: PASSWORD, accountId: 7, ...overrides };
}

async function signedIn(handler: Parameters<typeof fakeFetch>[0] = () => tokenResponse()) {
  const fake = fakeFetch(handler);
  const result = await signIn(input(), { fetch: fake.fetch });
  if (!result.ok) throw new Error(`sign-in failed: ${result.kind}`);
  return { fake, session: result.session };
}

describe("signIn", () => {
  it("posts the credentials to /auth/token on the chosen base", async () => {
    const { fake } = await signedIn();
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call.url).toBe("https://api.dev.schemeserve.com/auth/token");
    expect(call.init.method).toBe("POST");
    expect(call.init.redirect).toBe("error");
    expect(call.init.cache).toBe("no-store");
    expect(header(call.init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(call.init.body))).toEqual({ MasterAccountId: 7, Username: "nic", Password: PASSWORD });
  });

  it("returns a session with the identity from the token", async () => {
    const { session } = await signedIn(() => tokenResponse(fakeAccessToken({ UserId: "42", MasterAccountId: "7" })));
    expect(session.identity).toMatchObject({
      mode: "own",
      environment: "dev",
      base: "https://api.dev.schemeserve.com",
      accountId: 7,
      userId: 42,
      readOnly: false,
      // Task 10a: the access group of the token, for the settings warning of the export panel.
      accessGroup: "Administrators",
    });
    expect(session.current()).toEqual(session.identity);
    expect(tokenOf(session)).toBeTypeOf("string");
  });

  it("makes a read-only session on live", async () => {
    const fake = fakeFetch(() => tokenResponse());
    const result = await signIn(input({ environment: "live" }), { fetch: fake.fetch });
    expect(result.ok && result.session.identity.readOnly).toBe(true);
    expect(fake.calls[0].url).toBe("https://api.schemeserve.com/auth/token");
  });

  it("keeps the password out of the returned result", async () => {
    const fake = fakeFetch(() => tokenResponse());
    const result = await signIn(input(), { fetch: fake.fetch });
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    if (!result.ok) throw new Error("sign-in failed");
    expect(JSON.stringify(result.session)).not.toContain(PASSWORD);
    expect(JSON.stringify(result.session.identity)).not.toContain(PASSWORD);
  });

  it("exposes no token through keys, JSON, or a method result", async () => {
    const access = fakeAccessToken({ marker: "access-marker" });
    const { session } = await signedIn(() => tokenResponse(access, "refresh-marker"));
    expect(Object.keys(session)).not.toContain("accessToken");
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
    for (const text of values) {
      expect(text).not.toContain(access);
      expect(text).not.toContain("refresh-marker");
    }
    expect(tokenOf(session)).toBe(access);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2147483648, "7" as unknown as number])(
    "refuses account id %s and sends nothing",
    async (accountId) => {
      const fake = fakeFetch(() => tokenResponse());
      const result = await signIn(input({ accountId }), { fetch: fake.fetch });
      expect(result).toEqual({ ok: false, kind: "invalid-account-id" });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it("refuses an unknown environment and sends nothing", async () => {
    const fake = fakeFetch(() => tokenResponse());
    const result = await signIn(input({ environment: "prod" as SignInInput["environment"] }), { fetch: fake.fetch });
    expect(result).toEqual({ ok: false, kind: "unknown-environment" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each<[string, () => Response | Promise<Response>, string]>([
    ["a 401", () => json(401, {}), "bad-credentials"],
    ["no access token", () => json(200, { expiry: "2026-11-25T12:15:00Z", refreshToken: "r" }), "extra-step"],
    ["an empty access token", () => json(200, { accessToken: "", refreshToken: "r" }), "extra-step"],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
      "network",
    ],
    ["a 500", () => json(500, { message: "boom" }), "unexpected"],
    ["a 400", () => json(400, {}), "unexpected"],
    ["a body that is not JSON", () => new Response("<html>", { status: 200 }), "unexpected"],
    ["a token with no UserId claim", () => tokenResponse(fakeAccessToken({ UserId: undefined })), "unexpected"],
    ["a token for another account", () => tokenResponse(fakeAccessToken({ MasterAccountId: "8" })), "unexpected"],
    ["a token that is not a JWT", () => tokenResponse("not-a-jwt"), "unexpected"],
    ["a null body", () => json(200, null), "unexpected"],
    ["no refresh token", () => json(200, { accessToken: fakeAccessToken() }), "unexpected"],
    ["an empty refresh token", () => tokenResponse(fakeAccessToken(), ""), "unexpected"],
    ["a GRACE token", () => tokenResponse(fakeAccessToken({ TokenType: "GRACE" })), "limited-token"],
    ["a PASSWORD token", () => tokenResponse(fakeAccessToken({ TokenType: "PASSWORD" })), "limited-token"],
    ["a 2FA token", () => tokenResponse(fakeAccessToken({ TokenType: "2FA" })), "limited-token"],
    ["a PIN token", () => tokenResponse(fakeAccessToken({ TokenType: "PIN" })), "limited-token"],
    ["a token with no TokenType", () => tokenResponse(fakeAccessToken({ TokenType: undefined })), "limited-token"],
  ])("gives a typed failure on %s", async (_name, handler, kind) => {
    const fake = fakeFetch(handler);
    const result = await signIn(input(), { fetch: fake.fetch });
    expect(result).toEqual({ ok: false, kind });
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  });
});

describe("refresh", () => {
  it("ends the session when the refresh gives a GRACE token", async () => {
    const first = fakeAccessToken({ n: 1 });
    const responses = [tokenResponse(first, "refresh-1"), tokenResponse(fakeAccessToken({ TokenType: "GRACE" }), "refresh-2")];
    const { session } = await signedIn(() => responses.shift() ?? json(500, {}));
    expect(await session.refresh(first)).toBe(false);
    expect(session.current()).toBeUndefined();
  });

  it("posts the refresh token with the access token in Authorization", async () => {
    const first = fakeAccessToken({ n: 1 });
    const second = fakeAccessToken({ n: 2 });
    const responses = [tokenResponse(first, "refresh-1"), tokenResponse(second, "refresh-2")];
    const { fake, session } = await signedIn(() => responses.shift() ?? json(500, {}));

    expect(await session.refresh(first)).toBe(true);
    const call = fake.calls[1];
    expect(call.url).toBe("https://api.dev.schemeserve.com/auth/refresh");
    expect(call.init.method).toBe("POST");
    expect(call.init.redirect).toBe("error");
    expect(call.init.cache).toBe("no-store");
    expect(header(call.init, "authorization")).toBe(`Bearer ${first}`);
    expect(JSON.parse(String(call.init.body))).toEqual({ RefreshToken: "refresh-1" });
    expect(String(call.init.body)).not.toContain(PASSWORD);
    expect(tokenOf(session)).toBe(second);
  });

  it("refreshes on live, because /auth/refresh is an allowed POST", async () => {
    const responses = [tokenResponse(), tokenResponse(fakeAccessToken({ n: 2 }))];
    const fake = fakeFetch(() => responses.shift() ?? json(500, {}));
    const result = await signIn(input({ environment: "live" }), { fetch: fake.fetch });
    if (!result.ok) throw new Error("sign-in failed");
    expect(await result.session.refresh(tokenOf(result.session))).toBe(true);
    expect(fake.calls[1].url).toBe("https://api.schemeserve.com/auth/refresh");
  });

  it("runs one refresh for parallel callers", async () => {
    const gate = deferred<Response>();
    const used = fakeAccessToken({ n: 1 });
    let tokenCalls = 0;
    const { fake, session } = await signedIn((url) => {
      if (url.endsWith("/auth/token")) return tokenResponse(used);
      tokenCalls += 1;
      return gate.promise;
    });
    const waits = [session.refresh(used), session.refresh(used), session.refresh(used)];
    gate.resolve(tokenResponse(fakeAccessToken({ n: 2 }), "refresh-2"));
    expect(await Promise.all(waits)).toEqual([true, true, true]);
    expect(tokenCalls).toBe(1);
    expect(fake.calls.filter((call) => call.url.endsWith("/auth/refresh"))).toHaveLength(1);
  });

  it("refreshes a second time when the new token expires too", async () => {
    let n = 0;
    const { fake, session } = await signedIn(() => tokenResponse(fakeAccessToken({ n: ++n })));
    expect(await session.refresh(tokenOf(session))).toBe(true);
    expect(await session.refresh(tokenOf(session))).toBe(true);
    expect(tokenOf(session)).toBe(fakeAccessToken({ n: 3 }));
    expect(fake.calls).toHaveLength(3);
  });

  it("sends nothing after sign-out", async () => {
    const { fake, session } = await signedIn();
    const used = tokenOf(session);
    session.signOut();
    expect(await session.refresh(used)).toBe(false);
    expect(fake.calls).toHaveLength(1);
  });

  it("does not refresh again when the token already changed", async () => {
    const responses = [tokenResponse(fakeAccessToken({ n: 1 })), tokenResponse(fakeAccessToken({ n: 2 }))];
    const { fake, session } = await signedIn(() => responses.shift() ?? json(500, {}));
    const old = tokenOf(session);
    expect(await session.refresh(old)).toBe(true);
    expect(await session.refresh(old)).toBe(true);
    expect(fake.calls).toHaveLength(2);
  });

  it.each<[string, () => Response]>([
    ["a 401", () => json(401, {})],
    ["no access token", () => json(200, { refreshToken: "r" })],
    ["a token for another user", () => tokenResponse(fakeAccessToken({ UserId: "43" }))],
    ["a token for another account", () => tokenResponse(fakeAccessToken({ MasterAccountId: "8" }))],
  ])("ends the session on %s", async (_name, failure) => {
    const responses = [tokenResponse(), failure()];
    const { session } = await signedIn(() => responses.shift() ?? json(500, {}));
    expect(await session.refresh(tokenOf(session))).toBe(false);
    expect(session.current()).toBeUndefined();
    expect(tokenOf(session)).toBeUndefined();
  });

  it("ends the session on a network failure", async () => {
    let first = true;
    const { session } = await signedIn(() => {
      if (first) {
        first = false;
        return tokenResponse();
      }
      throw new TypeError("Failed to fetch");
    });
    expect(await session.refresh(tokenOf(session))).toBe(false);
    expect(session.current()).toBeUndefined();
  });

  it("drops a refresh answer that arrives after sign-out", async () => {
    const gate = deferred<Response>();
    const { session } = await signedIn((url) => (url.endsWith("/auth/token") ? tokenResponse() : gate.promise));
    const wait = session.refresh(tokenOf(session));
    session.signOut();
    gate.resolve(tokenResponse(fakeAccessToken({ n: 2 })));
    expect(await wait).toBe(false);
    expect(tokenOf(session)).toBeUndefined();
    expect(session.current()).toBeUndefined();
  });
});

describe("browser storage", () => {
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

  it("stays empty through sign-in, a call, a refresh, and sign-out", async () => {
    let calls = 0;
    const { session } = await signedIn((url) => {
      if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse(fakeAccessToken({ n: ++calls }));
      return calls === 1 ? json(401, {}) : json(200, { ok: true });
    });
    const api = createApiClient(session, { fetch: async () => json(200, {}) });
    await api.get("/users/self");
    await session.refresh(tokenOf(session));
    session.signOut();
    expect(local.length).toBe(0);
    expect(sessionStore.length).toBe(0);
    expect(local.writes).toEqual([]);
    expect(sessionStore.writes).toEqual([]);
  });
});

describe("signOut", () => {
  it("clears the tokens and changes the revision", async () => {
    const { session } = await signedIn();
    const before = session.identity;
    session.signOut();
    expect(tokenOf(session)).toBeUndefined();
    expect(session.current()).toBeUndefined();
    expect(() => session.assertCurrent(before)).toThrow();

    const again = await signedIn();
    expect(again.session.identity.revision).toBeGreaterThan(before.revision);
  });
});
