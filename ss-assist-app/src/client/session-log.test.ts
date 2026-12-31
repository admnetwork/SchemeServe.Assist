import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import { routeOf, OTHER_ROUTE } from "../domain/session-log/routes";
import { createJobs, USAGE_ROUTE } from "../jobs/usage/job";
import { CHECK_ROUTES, READ_POST_ROUTES, WRITE_ROUTES } from "./allowlist";
import { createApiClient, RawFile } from "./api";
import { signIn } from "./auth";
import { openCookieSession } from "./cookie-session";
import { readTemplateFile } from "./library";
import type { Session } from "./session";
import { loggedFetch, sessionLog } from "./session-log";

// The session log at the client (slice 13 Task 21). All names and values are made up.

const JOB_ID = "3f0c5a1e-6b2d-4c7f-8a9e-1d2c3b4a5f60";
const CORE_ID = "9a8b7c6d-1111-4222-8333-444455556666";
const CORRELATION = "x-ss-correlationid";
// Each source gets its own made-up value, so a failure names the source that let it through.
const SECRETS = ["Zebedee", "Quillfeather", "Dunmarrow", "Tidewell", "Oxbarrow", "Hazelgrave", "Merriwick", "Larkspurton", "Pennyfold"] as const;

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

const linesOf = (session: Session) => sessionLog(session).lines.map(({ at: _at, ms: _ms, call: _call, ...rest }) => rest);
// The call numbers count for the whole page, so a test compares them and does not name them.
const callsOf = (session: Session) => sessionLog(session).lines.map(({ call }) => call);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(handler: FetchHandler, jobId?: string) {
  const session = devSession();
  const fake = fakeFetch(handler);
  return { session, fake, api: createApiClient(session, { fetch: fake.fetch, jobId }) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the lines of the SchemeServe calls", () => {
  it("adds one line for each request, with its time and its status", async () => {
    const { session, api } = setup(() => json(200, {}));
    await api.get("/schemes/55");
    const [line] = sessionLog(session).lines;
    expect(line).toEqual({ at: expect.any(Number), action: "read", stage: "sent", route: "GET /schemes/{id}", status: 200, ms: expect.any(Number) });
  });

  it.each<[string, FetchHandler, object]>([
    ["an HTTP error", () => json(503, {}), { status: 503, code: "http" }],
    ["a reply that is not JSON", () => new Response("<p>", { status: 200 }), { status: 200, code: "bad-json" }],
    ["no answer", () => Promise.reject(new Error("synthetic")), { code: "network" }],
  ])("gives the code of %s", async (_name, handler, expected) => {
    const { session, api } = setup(handler);
    await api.get("/schemes/55");
    expect(linesOf(session)).toEqual([{ action: "read", stage: "sent", route: "GET /schemes/{id}", ...expected }]);
  });

  it("says that a refused call did not go out", async () => {
    const { session, api, fake } = setup(() => json(200, {}));
    await api.put("/rules/31001", {});
    expect(fake.calls).toHaveLength(0);
    expect(linesOf(session)).toEqual([{ action: "write", stage: "not-sent", route: OTHER_ROUTE, code: "read-only" }]);
  });

  it("gives the correlation id that Core names in the reply, else that of the job", async () => {
    const { session, api } = setup(() => new Response("{}", { status: 200, headers: { [CORRELATION]: CORE_ID } }));
    await api.get("/users/self");
    expect(linesOf(session)[0]).toMatchObject({ correlationId: CORE_ID });
    const withJob = setup(() => json(500, {}), JOB_ID);
    await withJob.api.get("/users/self");
    expect(linesOf(withJob.session)[0]).toMatchObject({ correlationId: JOB_ID, code: "http" });
    const none = setup(() => json(200, {}));
    await none.api.get("/users/self");
    expect(linesOf(none.session)[0]).not.toHaveProperty("correlationId");
  });

  it("shows both tries and the refresh after a 401", async () => {
    const second = fakeAccessToken({ n: 2 });
    const fake = fakeFetch((url, init) => {
      if (url.endsWith("/auth/token")) return tokenResponse(fakeAccessToken({ n: 1 }), "refresh-1");
      if (url.endsWith("/auth/refresh")) return tokenResponse(second, "refresh-2");
      return new Headers(init.headers).get("authorization") === `Bearer ${second}` ? json(200, {}) : json(401, {});
    });
    const signedIn = await signIn({ environment: "dev", username: "Zebedee", password: "pw", accountId: 7 }, { fetch: fake.fetch });
    if (!signedIn.ok) throw new Error("no session");
    await createApiClient(signedIn.session, { fetch: fake.fetch }).get("/users/self");
    expect(linesOf(signedIn.session)).toEqual([
      { action: "read", stage: "sent", route: "GET /users/self", status: 401, code: "unauthorized" },
      { action: "sign-in", stage: "sent", route: "POST /auth/refresh", status: 200 },
      { action: "read", stage: "sent", route: "GET /users/self", status: 200 },
    ]);
  });

  // A new route needs a name in domain/session-log/routes.ts. Without one, its lines say "other".
  it("has a name for each write, check, and read of the allow list", () => {
    const sample = (pattern: RegExp) =>
      pattern.source
        .replace(/^\^|\$$/g, "")
        .replaceAll("\\/", "/")
        .replace("([1-9][0-9]{0,9})", "55")
        .replace("(?:[A-Za-z0-9+]{1,256}={0,2})", "QUJD")
        .replace("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", JOB_ID);
    for (const { method, pattern } of [...WRITE_ROUTES, ...CHECK_ROUTES, ...READ_POST_ROUTES]) {
      expect(sample(pattern)).toMatch(pattern);
      expect(routeOf(method, sample(pattern)).name, pattern.source).not.toBe(OTHER_ROUTE);
    }
  });
});

describe("the lines of the Assist calls", () => {
  it("gives the workflow, the job, and the code of the Worker, and leaves the reply to the caller", async () => {
    const session = devSession();
    const fake = fakeFetch((url) => (url === USAGE_ROUTE ? new Response(null, { status: 204 }) : json(429, { error: "too-many-requests", message: "Zebedee" })));
    const jobs = createJobs("chat", session, fake.fetch);
    const job = jobs.open();
    const response = await jobs.send(job)("/apps/assist/api/chat", { method: "POST", body: "{}" });
    expect(await response.json()).toEqual({ error: "too-many-requests", message: "Zebedee" });
    jobs.end(job, "failed");
    await settle();
    expect(linesOf(session)).toEqual([
      { action: "model", stage: "chat", route: "POST /apps/assist/api/chat", status: 429, code: "http", correlationId: job.jobId },
      { action: "model", stage: "chat", route: "POST /apps/assist/api/chat", status: 429, code: "too-many-requests", correlationId: job.jobId },
      { action: "usage", stage: "chat", route: "POST /apps/assist/api/usage", status: 204, correlationId: job.jobId },
    ]);
  });

  const ACT = "/apps/assist/api/act";
  const broken = (error: unknown) => new Response(new ReadableStream({ start: (controller) => controller.error(error) }), { status: 200 });
  type Read = (response: Response) => Promise<unknown>;
  const readJson: Read = (response) => response.json();
  const readText: Read = (response) => response.text();

  it.each<[string, () => Response, Read, string]>([
    ["is not JSON, read as text", () => new Response("<p>Zebedee", { status: 200 }), readText, "bad-reply"],
    ["is not JSON, read as JSON", () => new Response("<p>Zebedee", { status: 200 }), readJson, "bad-reply"],
    ["breaks, read as text", () => broken(new TypeError("Zebedee")), readText, "network"],
    ["breaks, read as JSON", () => broken(new TypeError("Zebedee")), readJson, "network"],
    ["stops, because the person stopped it", () => broken(new DOMException("Zebedee", "AbortError")), readText, "stopped"],
  ])("adds a second line of the same call when the body of a 200 %s", async (_name, reply, read, code) => {
    const session = devSession();
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const response = await loggedFetch(session, async () => {
      clock += 200;
      return reply();
    }, { stage: "ingestion" })(ACT, { method: "POST" });
    clock += 3000;
    // The caller gets what it gets with no log.
    const plain = await read(reply()).then((value) => ({ value }), (error: unknown) => ({ error: String(error) }));
    expect(await read(response).then((value) => ({ value }), (error: unknown) => ({ error: String(error) }))).toEqual(plain);
    const line = { action: "model", stage: "ingestion", route: "POST /apps/assist/api/act", status: 200 };
    expect(linesOf(session)).toEqual([line, { ...line, code }]);
    expect(sessionLog(session).lines.map(({ ms }) => ms)).toEqual([200, 3200]);
    const [first, second] = callsOf(session);
    expect(first).toEqual(expect.any(Number));
    expect(second).toBe(first);
    expect(JSON.stringify(sessionLog(session))).not.toContain("Zebedee");
  });

  it("adds no second line for a good body, and gives another call another number", async () => {
    const session = devSession();
    const send = loggedFetch(session, async () => json(200, { name: "Zebedee" }), { stage: "ingestion" });
    expect(await (await send(ACT, { method: "POST" })).json()).toEqual({ name: "Zebedee" });
    expect(await (await send(ACT, { method: "POST" })).text()).toBe('{"name":"Zebedee"}');
    const [first, second] = callsOf(session);
    expect(callsOf(session)).toHaveLength(2);
    expect(second).not.toBe(first);
  });

  it("has a line at once for an error whose body never ends, and holds no copy of the body", async () => {
    const session = devSession();
    const cancel = vi.fn();
    const response = await loggedFetch(session, async () => new Response(new ReadableStream({ cancel }), { status: 502 }), { stage: "ingestion" })(ACT, { method: "POST" });
    expect(linesOf(session)).toEqual([{ action: "model", stage: "ingestion", route: "POST /apps/assist/api/act", status: 502, code: "http" }]);
    // With a copy of the body, the source gets no cancel until both parts cancel.
    await response.body?.cancel();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("does not watch the body of another host", async () => {
    const session = devSession();
    const response = await loggedFetch(session, async () => new Response("<p>", { status: 200 }))("https://api.dev.schemeserve.com/auth/refresh", { method: "POST" });
    await response.text();
    expect(sessionLog(session).lines).toHaveLength(1);
  });

  it("tells a stop of the person from a network failure, and throws the same error", async () => {
    const session = devSession();
    const stop = new DOMException("Zebedee", "AbortError");
    await expect(loggedFetch(session, () => Promise.reject(stop), { stage: "chat" })("/apps/assist/api/chat", { method: "POST" })).rejects.toBe(stop);
    const broken = new TypeError("Zebedee");
    await expect(loggedFetch(session, () => Promise.reject(broken), { stage: "chat" })("/apps/assist/api/chat", { method: "POST" })).rejects.toBe(broken);
    expect(linesOf(session).map(({ code }) => code)).toEqual(["stopped", "network"]);
  });
});

describe("no client data in the log", () => {
  it("keeps nothing of a path, a query, a body, a reply, an error text, a header, or a file name", async () => {
    const [inPath, inQuery, inBody, inReply, inError, inHeader, inFile, inWorker, inLink] = SECRETS;
    let status = 200;
    const { session, fake, api } = setup(() => new Response(JSON.stringify({ name: inReply, message: inError, error: inWorker }), { status, headers: { [CORRELATION]: inHeader, "x-name": inHeader } }));
    const jobs = createJobs("ingestion", session, fake.fetch);
    const job = jobs.open();
    let calls = 0;
    for (status of [200, 400, 404, 500]) {
      await api.get(`/${inPath}/${inPath}`);
      await api.get(`/clients/${inPath}`);
      await api.get(`/clients/?search=${inQuery}&Size=50&Skip=0`);
      await api.post("/quote/", { name: inBody }, { errorText: true });
      await api.post("/questionsets/scheme/55/", { name: inBody }, { errorBody: true });
      await api.post(`/${inPath}`, { name: inBody });
      await api.post("/fileuploads/upload", new RawFile(`${inFile}.pdf`, new Blob([inBody])));
      const response = await jobs.send(job)("/apps/assist/api/act", { method: "POST", headers: { "x-name": inHeader }, body: JSON.stringify({ text: inBody }) });
      expect(await response.text()).toContain(inReply);
      await readTemplateFile(loggedFetch(session, fake.fetch), `https://schemeservedevuk.blob.core.windows.net/archive/${inLink}.docx?sig=${inLink}`, "dev");
      // The body of an error has a code that the log does not know, so its second line says "other".
      calls += status === 200 ? 9 : 10;
    }
    await settle();
    const { lines } = sessionLog(session);
    expect(lines).toHaveLength(calls);
    // The test did send each value.
    const sent = JSON.stringify(fake.calls.map(({ url, init }) => [url, init.headers, typeof init.body === "string" ? init.body : ""]));
    for (const value of [inPath, inQuery, inBody, inFile, inLink]) expect(sent).toContain(value);
    for (const value of SECRETS) expect(JSON.stringify(lines).toLowerCase(), value).not.toContain(value.toLowerCase());
  });

  it("keeps nothing of an error that fetch throws", async () => {
    const { session, api } = setup(() => Promise.reject(new Error("Zebedee")));
    await api.get("/schemes/55");
    expect(JSON.stringify(sessionLog(session))).not.toContain("Zebedee");
  });
});

describe("the life of the log", () => {
  it("ends with the session, and a late answer adds nothing", async () => {
    const { session, api } = setup(() => json(200, {}));
    await api.get("/schemes/55");
    expect(sessionLog(session).lines).toHaveLength(1);
    session.signOut();
    expect(sessionLog(session)).toEqual({ lines: [], dropped: 0 });
    await api.get("/schemes/55");
    expect(sessionLog(session)).toEqual({ lines: [], dropped: 0 });
  });

  it("ends with a 401 that ends the session, and a new session starts with no lines", async () => {
    const { session, api } = setup(() => json(401, {}));
    expect(await api.get("/schemes/55")).toMatchObject({ kind: "session-ended" });
    expect(sessionLog(session).lines).toEqual([]);
    expect(sessionLog(devSession()).lines).toEqual([]);
  });

  it("has one log for each session, for all its clients", async () => {
    const { session, api, fake } = setup(() => json(200, {}));
    await api.get("/schemes/55");
    await createApiClient(session, { fetch: fake.fetch }).get("/users/self");
    expect(sessionLog(session).lines).toHaveLength(2);
    expect(sessionLog(devSession()).lines).toHaveLength(0);
  });
});

describe("a failure of the log", () => {
  it("never breaks a read, a write, or an Assist call", async () => {
    const { session, api, fake } = setup((url) => (url.startsWith("/") ? json(500, { error: "failed" }) : json(200, { id: 1 })));
    const send = loggedFetch(session, fake.fetch, { stage: "chat" });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("synthetic");
    });
    vi.spyOn(performance, "now").mockImplementation(() => {
      throw new Error("synthetic");
    });
    expect(await api.get("/schemes/55")).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect(await api.post("/quote/", {}, { errorText: true })).toEqual({ ok: true, status: 200, data: { id: 1 } });
    expect(await api.put("/rules/1", {})).toEqual({ ok: false, kind: "read-only" });
    const response = await send("/apps/assist/api/chat", { method: "POST" });
    expect(await response.json()).toEqual({ error: "failed" });
    vi.restoreAllMocks();
    expect(sessionLog(session).lines).toEqual([]);
  });

  it("never breaks a call whose reply the log cannot read", async () => {
    const odd = Object.freeze({ ok: false, status: 500 }) as unknown as Response;
    const session = devSession();
    expect(await loggedFetch(session, async () => odd, { stage: "chat" })("/apps/assist/api/chat", { method: "POST" })).toBe(odd);
    await settle();
    expect(linesOf(session)).toEqual([{ action: "model", stage: "chat", route: "POST /apps/assist/api/chat", status: 500, code: "http" }]);
  });
});
