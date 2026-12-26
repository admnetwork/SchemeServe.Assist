import { describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, header, json, tokenResponse } from "../../test/fake-fetch";
import { createApiClient, RawFile, WRITE_TIMEOUT_MS } from "./api";
import { signIn } from "./auth";
import { bindToken } from "./token-access";
import { openSession, StaleSessionError, type Session, type SessionIdentity } from "./session";

// A hand-made session, so a test can set a base or a token that sign-in never gives.
function handSession(overrides: Partial<SessionIdentity> = {}, token: { value: string | undefined } = { value: "t-1" }): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity: SessionIdentity = Object.freeze({ ...state.identity, ...overrides });
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => token.value);
  return session;
}

async function ownSession(environment: "dev" | "live", handler: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(handler);
  const result = await signIn({ environment, username: "nic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
  if (!result.ok) throw new Error(`sign-in failed: ${result.kind}`);
  return { fake, session: result.session };
}

describe("createApiClient", () => {
  it("sends a GET with the bearer token and parses JSON", async () => {
    const fake = fakeFetch(() => json(200, { Username: "nic" }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    const result = await api.get("/users/self");
    expect(result).toEqual({ ok: true, status: 200, data: { Username: "nic" } });
    const [call] = fake.calls;
    expect(call.url).toBe("https://api.dev.schemeserve.com/users/self");
    expect(call.init.method).toBe("GET");
    expect(call.init.redirect).toBe("error");
    expect(call.init.cache).toBe("no-store");
    expect(header(call.init, "authorization")).toBe("Bearer t-1");
  });

  it("sends a JSON body on a write", async () => {
    const fake = fakeFetch(() => json(200, { id: 1 }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    const result = await api.post("/questionsets/scheme/1/", { name: "A" });
    expect(result).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/questionsets/scheme/1/");
    expect(fake.calls[0].init.method).toBe("POST");
    expect(header(fake.calls[0].init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(fake.calls[0].init.body))).toEqual({ name: "A" });
  });

  it("keeps the colon of the publish route in the URL", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect((await api.post("/questionsets/scheme/12:publish")).ok).toBe(true);
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/questionsets/scheme/12:publish");
    expect(fake.calls[0].init.body).toBeUndefined();
  });

  it.each(["put", "patch", "delete"] as const)("refuses %s on dev and sends nothing", async (method) => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    const path = "/questionsets/scheme/1/";
    const result = method === "delete" ? await api.delete(path) : await api[method](path, { a: 1 });
    expect(result).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each(["/schemes/1", "/questionsets/scheme/1.5/", "/questionsets/scheme/1:publish?questionSetId=2"])(
    "refuses POST %s on dev and sends nothing",
    async (path) => {
      const fake = fakeFetch(() => json(200, {}));
      const api = createApiClient(handSession(), { fetch: fake.fetch });
      expect(await api.post(path, {})).toEqual({ ok: false, kind: "read-only" });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it.each([
    "https://example.test",
    "https://api.dev.schemeserve.com/",
    "http://api.dev.schemeserve.com",
    "https://API.dev.schemeserve.com",
  ])("refuses the unknown base %s and sends nothing", async (base) => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession({ base }), { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "unknown-base" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    "users/self",
    "",
    "//evil.test/x",
    "/users//self",
    "/users/../auth",
    "/users/%2e%2e/auth",
    "/users/%2E%2E/auth",
    "/users/%2e/x",
    "/users\\self",
    "/users/self#x",
    "/users/self?a=//b",
    "https://evil.test/x",
    "/.\n./users",
    "/\t/evil.com",
    "/x\r\nHost: evil",
    "/x y",
    "/x\u0000",
    "/x\u007f",
    "/users/a%2fb",
    "/users/a%2Fb",
    "/users/a%5cb",
    "/users/a%5Cb",
    "/users/a%252e%252e",
    "/users/a%25",
    "/%41uth/token",
    "/aut%68/token",
    "/users/a%20b",
    "/users/a%2fb?x=1",
    "/users/%2e%2e?x=1",
    "/users/../auth?x=1",
    "/users\\self?x=1",
    "//evil.test/x?x=1",
    "/schemes/?next=/a",
    "/schemes/?a=b#c",
    "/schemes/?a=%2",
    "/schemes/?a=%zz",
    "/schemes/?a=b?c",
    "/schemes/?a=b c",
    "/schemes/?a='b'",
  ])("refuses the path %j and sends nothing", async (path) => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.get(path)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  // Slice 7 Task 21: canSend matches the path as text, so a document file must not reach it in another spelling.
  it.each(["//documents/1/file", "/x/../documents/1/file", "/%64ocuments/1/file", "/documents/1/%66ile"])(
    "refuses GET %j to a document file in another spelling and sends nothing",
    async (path) => {
      const fake = fakeFetch(() => json(200, {}));
      const api = createApiClient(handSession(), { fetch: fake.fetch });
      expect(await api.get(path)).toEqual({ ok: false, kind: "bad-path" });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it.each(["/auth/token", "/auth/refresh", "/auth/login", "/AUTH/token", "/Auth/x", "/auth", "/auth?x=1"])(
    "refuses the auth route %s and sends nothing",
    async (path) => {
      const fake = fakeFetch(() => json(200, {}));
      const api = createApiClient(handSession(), { fetch: fake.fetch });
      expect(await api.post(path, {})).toEqual({ ok: false, kind: "auth-route" });
      expect(await api.get(path)).toEqual({ ok: false, kind: "auth-route" });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it("does not take /authors for an auth route", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect((await api.get("/authors/1")).ok).toBe(true);
  });

  it.each([
    ["/schemes", "/schemes/"],
    ["/schemes/", "/schemes/"],
    ["/schemes?page=2", "/schemes/?page=2"],
    ["/schemes/?page=2", "/schemes/?page=2"],
    ["/schemes?next=%2Fa", "/schemes/?next=%2Fa"],
  ])("ends the collection route %s with one slash", async (path, sent) => {
    const fake = fakeFetch(() => json(200, []));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    await api.get(path, { collection: true });
    expect(fake.calls[0].url).toBe(`https://api.dev.schemeserve.com${sent}`);
  });

  it("allows a percent escape in the query", async () => {
    const fake = fakeFetch(() => json(200, []));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect((await api.get("/schemes/?name=a%20b")).ok).toBe(true);
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/schemes/?name=a%20b");
  });

  // The query part holds only the output of encodeURIComponent: unreserved characters, = and &, and %XX escapes.
  it.each(["/schemes/?Search=24%2F7&Size=100", "/schemes/?Search=100%25&Size=100", "/schemes/?Search=a..b", "/schemes/?Search=a%5Cb%2e%2E"])(
    "accepts the query in %s and keeps it unchanged",
    async (path) => {
      const fake = fakeFetch(() => json(200, []));
      const api = createApiClient(handSession(), { fetch: fake.fetch });
      expect((await api.get(path)).ok).toBe(true);
      expect(fake.calls[0].url).toBe(`https://api.dev.schemeserve.com${path}`);
    },
  );

  it("keeps a route that is not a collection as given", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    await api.get("/users/self?x=1");
    expect(fake.calls[0].url).toBe("https://api.dev.schemeserve.com/users/self?x=1");
  });

  it.each([undefined, ""])("sends nothing without a token (%j)", async (token) => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession({}, { value: token }), { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "no-token" });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses a call after sign-out and sends nothing", async () => {
    const { session } = await ownSession("dev", () => tokenResponse());
    session.signOut();
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "signed-out" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each(["post", "put", "patch", "delete"] as const)("refuses %s on live and sends nothing", async (method) => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession({ environment: "live", base: "https://api.schemeserve.com", readOnly: true }), {
      fetch: fake.fetch,
    });
    const path = "/questionsets/scheme/1/";
    const result = method === "delete" ? await api.delete(path) : await api[method](path, {});
    expect(result).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses a write on a read-only session that is not live", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession({ readOnly: true }), { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", {})).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("allows a GET on live", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession({ environment: "live", base: "https://api.schemeserve.com", readOnly: true }), {
      fetch: fake.fetch,
    });
    expect((await api.get("/users/self")).ok).toBe(true);
  });

  it("gives a typed failure on an error status", async () => {
    const fake = fakeFetch(() => json(404, { message: "no" }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.get("/schemes/9")).toEqual({ ok: false, kind: "http", status: 404 });
  });

  it("keeps the body text of a 400 when the call asks for it", async () => {
    const fake = fakeFetch(() => json(400, { title: "bad" }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", {}, { errorBody: true })).toEqual({
      ok: false,
      kind: "bad-request",
      status: 400,
      body: JSON.stringify({ title: "bad" }),
    });
  });

  it("gives the 400 failure with no body text when the body cannot be read", async () => {
    const response = json(400, {});
    vi.spyOn(response, "text").mockRejectedValue(new Error("stream failed"));
    const api = createApiClient(handSession(), { fetch: fakeFetch(() => response).fetch });
    expect(await api.post("/questionsets/scheme/1/", {}, { errorBody: true })).toEqual({
      ok: false,
      kind: "bad-request",
      status: 400,
      body: undefined,
    });
  });

  it.each([404, 409, 500])("does not read the body of a %s when the call asks for the error body", async (status) => {
    const response = json(status, { title: "Core text" });
    const text = vi.spyOn(response, "text");
    const api = createApiClient(handSession(), { fetch: fakeFetch(() => response).fetch });
    const result = await api.post("/questionsets/scheme/1/", {}, { errorBody: true });
    expect(result).toEqual({ ok: false, kind: "http", status });
    expect(result).not.toHaveProperty("body");
    expect(text).not.toHaveBeenCalled();
  });

  it.each([400, 403, 409, 500, 503])("keeps the body text of a %s when the call asks for the error text", async (status) => {
    const fake = fakeFetch(() => json(status, { title: "Core text" }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.post("/quote/900003:setstatus", { status: "Draft" }, { errorText: true })).toEqual({
      ok: false,
      kind: "http",
      status,
      body: JSON.stringify({ title: "Core text" }),
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives the failure with no body text when the error text cannot be read", async () => {
    const response = json(409, {});
    vi.spyOn(response, "text").mockRejectedValue(new Error("stream failed"));
    const api = createApiClient(handSession(), { fetch: fakeFetch(() => response).fetch });
    expect(await api.post("/quote/900003:setstatus", {}, { errorText: true })).toEqual({ ok: false, kind: "http", status: 409, body: undefined });
  });

  it("does not read the body of a 400 when the call does not ask for it", async () => {
    const response = json(400, { title: "Core text" });
    const text = vi.spyOn(response, "text");
    const api = createApiClient(handSession(), { fetch: fakeFetch(() => response).fetch });
    expect(await api.post("/questionsets/scheme/1/", {})).toEqual({ ok: false, kind: "http", status: 400 });
    expect(text).not.toHaveBeenCalled();
  });

  it("gives a typed failure on a network error or a redirect", async () => {
    const fake = fakeFetch(() => {
      throw new TypeError("Failed to fetch");
    });
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.get("/schemes/9")).toEqual({ ok: false, kind: "network" });
  });

  it("gives a typed failure on a body that is not JSON", async () => {
    const fake = fakeFetch(() => new Response("<html>", { status: 200 }));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.get("/schemes/9")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("ends the session on a 401 when the session cannot refresh", async () => {
    const fake = fakeFetch(() => json(401, {}));
    const session = handSession();
    const signOut = vi.spyOn(session, "signOut");
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "session-ended", status: 401 });
    expect(signOut).toHaveBeenCalledOnce();
    expect(fake.calls).toHaveLength(1);
  });
});

describe("401 and a new cookie", () => {
  // A hand-made session that reads a new token from the cookie on a 401, as cookie mode does.
  function rereadSession(next: string | undefined) {
    const token = { value: "t-1" as string | undefined };
    const session = handSession({}, token);
    const used: (string | undefined)[] = [];
    session.readCookieAgain = (seen) => {
      used.push(seen);
      if (next === undefined || next === seen) return false;
      token.value = next;
      return true;
    };
    return { session, used };
  }

  it("sends a GET once more with the new token", async () => {
    const fake = fakeFetch((_url, init) => (header(init, "authorization") === "Bearer t-1" ? json(401, {}) : json(200, { a: 1 })));
    const { session, used } = rereadSession("t-2");
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: true, status: 200, data: { a: 1 } });
    expect(used).toEqual(["t-1"]);
    expect(fake.calls.map((call) => header(call.init, "authorization"))).toEqual(["Bearer t-1", "Bearer t-2"]);
  });

  it("never sends a write again", async () => {
    const fake = fakeFetch(() => json(401, {}));
    const { session } = rereadSession("t-2");
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", { a: 1 })).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
    expect(fake.calls).toHaveLength(1);
  });

  it("ends the session when the cookie has no new token", async () => {
    const fake = fakeFetch(() => json(401, {}));
    const { session } = rereadSession(undefined);
    const signOut = vi.spyOn(session, "signOut");
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/users/self")).toEqual({ ok: false, kind: "session-ended", status: 401 });
    expect(signOut).toHaveBeenCalledOnce();
    expect(fake.calls).toHaveLength(1);
  });
});

describe("401 and refresh", () => {
  it("refreshes once for parallel calls and retries each call once", async () => {
    const first = fakeAccessToken({ n: 1 });
    const second = fakeAccessToken({ n: 2 });
    const gate = deferred<Response>();
    const { fake, session } = await ownSession("dev", (url, init) => {
      if (url.endsWith("/auth/token")) return tokenResponse(first, "refresh-1");
      if (url.endsWith("/auth/refresh")) return gate.promise;
      return header(init, "authorization") === `Bearer ${second}` ? json(200, { url }) : json(401, {});
    });
    const api = createApiClient(session, { fetch: fake.fetch });
    const calls = [api.get("/a"), api.get("/b"), api.get("/c")];
    await new Promise((resolve) => setTimeout(resolve, 0));
    gate.resolve(tokenResponse(second, "refresh-2"));
    const results = await Promise.all(calls);
    expect(results.map((result) => result.ok)).toEqual([true, true, true]);
    const urls = fake.calls.map((call) => call.url.replace("https://api.dev.schemeserve.com", ""));
    expect(urls.filter((url) => url === "/auth/refresh")).toHaveLength(1);
    for (const path of ["/a", "/b", "/c"]) expect(urls.filter((url) => url === path)).toHaveLength(2);
  });

  it("retries only once", async () => {
    const { fake, session } = await ownSession("dev", (url) => {
      if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
      return json(401, {});
    });
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/a")).toEqual({ ok: false, kind: "unauthorized", status: 401 });
    expect(fake.calls.map((call) => new URL(call.url).pathname)).toEqual(["/auth/token", "/a", "/auth/refresh", "/a"]);
  });

  it("never sends a write again after a refresh, and keeps the new token for later calls", async () => {
    const second = fakeAccessToken({ n: 2 });
    const { fake, session } = await ownSession("dev", (url, init) => {
      if (url.endsWith("/auth/token")) return tokenResponse();
      if (url.endsWith("/auth/refresh")) return tokenResponse(second, "refresh-2");
      if (init.method === "POST") return json(401, {});
      return json(200, {});
    });
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", { name: "A" })).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
    expect(fake.calls.map((call) => new URL(call.url).pathname)).toEqual(["/auth/token", "/questionsets/scheme/1/", "/auth/refresh"]);
    expect((await api.get("/a")).ok).toBe(true);
    expect(header(fake.calls[3].init, "authorization")).toBe(`Bearer ${second}`);
  });

  it("never sends a write again after a refresh, also with the error body option", async () => {
    const { fake, session } = await ownSession("dev", (url, init) => {
      if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
      return init.method === "POST" ? json(401, {}) : json(200, {});
    });
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", {}, { errorBody: true })).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
    expect(fake.calls.filter((call) => call.init.method === "POST" && !call.url.includes("/auth/"))).toHaveLength(1);
  });

  it("puts a time limit on a write only", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    await api.get("/a");
    await api.post("/questionsets/scheme/1/", {});
    expect(fake.calls[0].init.signal).toBeUndefined();
    expect(fake.calls[1].init.signal).toBeInstanceOf(AbortSignal);
  });

  // Slice 10 Task 10 review: the upload of a large lookup file can take longer than WRITE_TIMEOUT_MS.
  it("gives a raw file its own time limit when it has one, and WRITE_TIMEOUT_MS when it has none", async () => {
    const timeouts: number[] = [];
    const original = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      timeouts.push(ms);
      return original(ms);
    });
    try {
      const fake = fakeFetch(() => json(202, {}));
      const api = createApiClient(handSession(), { fetch: fake.fetch });
      await api.post("/fileuploads/upload", new RawFile("a.json", new Blob(["{}"]), 600_000));
      await api.post("/fileuploads/upload", new RawFile("b.json", new Blob(["{}"])));
      expect(fake.calls).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
    expect(timeouts).toEqual([600_000, WRITE_TIMEOUT_MS]);
  });

  it("gives the kind timeout when a write takes too long", async () => {
    const fake = fakeFetch(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", {}, { errorBody: true })).toEqual({ ok: false, kind: "timeout" });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives the kind timeout when the time limit ends while the body of a write is read", async () => {
    const response = json(200, {});
    vi.spyOn(response, "text").mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    const fake = fakeFetch(() => response);
    const api = createApiClient(handSession(), { fetch: fake.fetch });
    expect(await api.post("/questionsets/scheme/1/", {}, { errorBody: true })).toEqual({ ok: false, kind: "timeout" });
  });

  it("ends the session when the refresh fails", async () => {
    const { fake, session } = await ownSession("dev", (url) => {
      if (url.endsWith("/auth/token")) return tokenResponse();
      return json(401, {});
    });
    const api = createApiClient(session, { fetch: fake.fetch });
    expect(await api.get("/a")).toEqual({ ok: false, kind: "session-ended" });
    expect(session.current()).toBeUndefined();
    expect(fake.calls.map((call) => new URL(call.url).pathname)).toEqual(["/auth/token", "/a", "/auth/refresh"]);
  });
});

describe("stale identity", () => {
  it("discards a response that arrives after sign-out", async () => {
    const gate = deferred<Response>();
    const { fake, session } = await ownSession("dev", (url) => (url.endsWith("/auth/token") ? tokenResponse() : gate.promise));
    const api = createApiClient(session, { fetch: fake.fetch });
    const call = api.get("/users/self");
    await new Promise((resolve) => setTimeout(resolve, 0));
    session.signOut();
    gate.resolve(json(200, { Username: "nic" }));
    await expect(call).rejects.toBeInstanceOf(StaleSessionError);
  });

  it("discards a response that arrives after the identity changed", async () => {
    const gate = deferred<Response>();
    const first = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
    let identity = first.identity;
    const session: Session = {
      identity,
      current: () => identity,
      assertCurrent: (seen) => {
        if (seen !== identity) throw new StaleSessionError();
      },
      signOut: () => {},
    };
    bindToken(session, () => "t-1");
    const fake = fakeFetch(() => gate.promise);
    const api = createApiClient(session, { fetch: fake.fetch });
    const call = api.get("/users/self");
    await new Promise((resolve) => setTimeout(resolve, 0));
    identity = Object.freeze({ ...identity, revision: identity.revision + 1 });
    gate.resolve(json(200, {}));
    await expect(call).rejects.toBeInstanceOf(StaleSessionError);
  });
});

// Slice 14 Task 11: a client with a job id sends it on each SchemeServe call, so that Core logs the call under the job.
describe("the correlation header of a job", () => {
  const JOB_ID = "3f0c5a1e-6b2d-4c7f-8a9e-1d2c3b4a5f60";
  const HEADER = "x-ss-correlationid";

  type Api = ReturnType<typeof createApiClient>;
  const CALLS: [string, (api: Api) => Promise<unknown>][] = [
    ["a GET", (api) => api.get("/users/self")],
    ["a GET of a collection", (api) => api.get("/schemes?Search=a", { collection: true })],
    ["a POST", (api) => api.post("/questionsets/scheme/1/", { a: 1 })],
    ["a POST that reads the error body", (api) => api.post("/questionsets/scheme/1/", { a: 1 }, { errorBody: true })],
    ["a POST that reads the error text", (api) => api.post("/quote/", { a: 1 }, { errorText: true })],
    ["an upload", (api) => api.post("/fileuploads/upload", new RawFile("a.md", new Blob(["a"])))],
    ["a PUT", (api) => api.put("/datalookups/71", {})],
    ["a PUT that reads the error text", (api) => api.put("/datalookups/71", {}, { errorText: true })],
    ["a PATCH", (api) => api.patch("/rules/31001", [])],
    ["a PATCH that reads the error text", (api) => api.patch("/rules/31001", [], { errorText: true })],
  ];

  it.each(CALLS)("sends the job id on %s", async (_name, run) => {
    const fake = fakeFetch(() => json(200, {}));
    await run(createApiClient(handSession(), { fetch: fake.fetch, jobId: JOB_ID }));
    expect(fake.calls).toHaveLength(1);
    expect(header(fake.calls[0].init, HEADER)).toBe(JOB_ID);
    expect(header(fake.calls[0].init, "authorization")).toBe("Bearer t-1");
  });

  it.each(CALLS)("sends no header on %s with no job id", async (_name, run) => {
    const fake = fakeFetch(() => json(200, {}));
    await run(createApiClient(handSession(), { fetch: fake.fetch }));
    expect(fake.calls).toHaveLength(1);
    expect(new Headers(fake.calls[0].init.headers).has(HEADER)).toBe(false);
  });

  it.each(["", "job-1", `${JOB_ID} `, `{${JOB_ID}}`, `${JOB_ID}\r\nx-other: 1`, JOB_ID.replaceAll("-", "")])("sends the call with no header when the job id is not a GUID: %j", async (jobId) => {
    const fake = fakeFetch(() => json(200, {}));
    expect((await createApiClient(handSession(), { fetch: fake.fetch, jobId }).get("/users/self")).ok).toBe(true);
    expect(new Headers(fake.calls[0].init.headers).has(HEADER)).toBe(false);
  });

  it("sends the job id again on the second try after a refresh, and not on the auth calls", async () => {
    const second = fakeAccessToken({ n: 2 });
    const { fake, session } = await ownSession("dev", (url, init) => {
      if (url.endsWith("/auth/token")) return tokenResponse(fakeAccessToken({ n: 1 }), "refresh-1");
      if (url.endsWith("/auth/refresh")) return tokenResponse(second, "refresh-2");
      return header(init, "authorization") === `Bearer ${second}` ? json(200, {}) : json(401, {});
    });
    expect((await createApiClient(session, { fetch: fake.fetch, jobId: JOB_ID }).get("/a")).ok).toBe(true);
    expect(fake.calls.map((call) => [new URL(call.url).pathname, header(call.init, HEADER)])).toEqual([
      ["/auth/token", undefined],
      ["/a", JOB_ID],
      ["/auth/refresh", undefined],
      ["/a", JOB_ID],
    ]);
  });

  it("does not change the write rules or the environment rules", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const options = { fetch: fake.fetch, jobId: JOB_ID };
    expect(await createApiClient(handSession(), options).put("/rules/31001", {})).toEqual({ ok: false, kind: "read-only" });
    expect(await createApiClient(handSession({ readOnly: true }), options).post("/quote/", {})).toEqual({ ok: false, kind: "read-only" });
    expect(await createApiClient(handSession({ base: "https://example.test" }), options).get("/a")).toEqual({ ok: false, kind: "unknown-base" });
    expect(await createApiClient(handSession(), options).get("/auth/token")).toEqual({ ok: false, kind: "auth-route" });
    expect(fake.calls).toHaveLength(0);
  });
});
