import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, responseReply, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import type { Proposal } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import worker, { type Env } from "../index";

const MODEL = "@cf/zai-org/glm-5.3";
const DEV = "https://acme.dev.schemeserve.com";
const LOCAL = "http://127.0.0.1:8787";
const VITE = "http://127.0.0.1:5173";
const ACT = "/apps/assist/api/act";

let pair: TestKeyPair;
let token: string;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});

function makeEnv(steps: FakeAiStep[] = [{ reply: responseReply("You said hello.") }], withAi = true): { env: Env; ai: FakeAi } {
  const ai = new FakeAi(steps);
  const env: Env = {
    ASSETS: { fetch: async () => new Response("asset") },
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  if (withAi) env.AI = ai;
  return { env, ai };
}

const SOURCE = {
  name: "Signed-in user",
  environment: "dev",
  path: "/users/self",
  readAt: "2026-11-25T10:00:00Z",
  fields: ["id", "firstName", "lastName", "email"],
  size: { fields: 4 },
};

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ message: "Say hello back", sources: [SOURCE], ...overrides });
}

type PostOptions = {
  origin?: string | null;
  cookie?: string | null;
  method?: string;
  raw?: string;
  contentType?: string | null;
  contentLength?: string;
};

function post(site: string, options: PostOptions = {}): Request {
  const headers = new Headers();
  const contentType = options.contentType === undefined ? "application/json" : options.contentType;
  if (contentType !== null) headers.set("Content-Type", contentType);
  if (options.contentLength !== undefined) headers.set("Content-Length", options.contentLength);
  const origin = options.origin === undefined ? site : options.origin;
  if (origin !== null) headers.set("Origin", origin);
  const cookie = options.cookie === undefined ? (site === LOCAL ? null : token) : options.cookie;
  if (cookie !== null) headers.set("Cookie", `ss_access=${cookie}`);
  const method = options.method ?? "POST";
  return new Request(`${site}${ACT}`, {
    method,
    headers,
    // A byte body gets no default Content-Type, so a test can send none.
    body: method === "GET" || method === "HEAD" ? undefined : new TextEncoder().encode(options.raw ?? body()),
  });
}

describe("POST /apps/assist/api/act", () => {
  it("returns a valid proposal from the model reply on a dev host", async () => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const proposal = (await response.json()) as Proposal;
    expect(validateProposal(proposal)).toEqual([]);
    expect(proposal.title).toBe("Say hello back");
    expect(proposal.environment).toBe("dev");
    expect(proposal.accountId).toBe("7");
    expect(proposal.context.sources).toEqual([{ id: "source-1", ...SOURCE }]);
    expect(proposal.context.notRead).toEqual([]);
    expect(proposal.action.method).toEqual({ kind: "model", model: MODEL, task: "echo", durationMs: expect.any(Number) });
    expect(proposal.action.evidence).toEqual([expect.objectContaining({ quote: "You said hello." })]);
    expect(proposal.action.issues).toEqual([]);
    expect(proposal.change).toEqual({ steps: [] });
    expect(proposal.result).toBeNull();
    expect(ai.calls).toHaveLength(1);
    const messages = ai.calls[0]!.inputs.messages as { role: string; content: string }[];
    expect(messages.at(-1)).toEqual({ role: "user", content: "Say hello back" });
  });

  it("reads a chat completion reply too", async () => {
    const { env } = makeEnv([{ reply: choicesReply("Hello again.") }]);
    const proposal = (await (await worker.fetch(post(DEV), env)).json()) as Proposal;
    expect(proposal.action.evidence[0]!.quote).toBe("Hello again.");
  });

  it("uses the first line of the message as the title, and shortens a long one", async () => {
    const { env } = makeEnv();
    const long = `${"word ".repeat(40)}\nsecond line`;
    const proposal = (await (await worker.fetch(post(DEV, { raw: body({ message: long }) }), env)).json()) as Proposal;
    expect(proposal.title.length).toBeLessThanOrEqual(80);
    expect(proposal.title).not.toContain("second line");
  });

  it("gives 403 when the token has no MasterAccountId", async () => {
    const { env, ai } = makeEnv();
    const noAccount = await signToken(pair, validClaims());
    const response = await worker.fetch(post(DEV, { cookie: noAccount }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "no_account" });
    expect(ai.calls).toEqual([]);
  });

  it("in local dev mode uses dev, account 0, and a note", async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(post(LOCAL, { origin: VITE }), env);
    expect(response.status).toBe(200);
    const proposal = (await response.json()) as Proposal;
    expect(validateProposal(proposal)).toEqual([]);
    expect(proposal.environment).toBe("dev");
    expect(proposal.accountId).toBe("0");
    expect(proposal.action.issues).toEqual([expect.objectContaining({ id: "local:account", blocking: false })]);
  });

  it.each(["labs", "beta", "live"])("in local dev mode takes the environment %s from the body", async (name) => {
    const { env } = makeEnv();
    const response = await worker.fetch(post(LOCAL, { origin: VITE, raw: body({ environment: name }) }), env);
    expect(response.status).toBe(200);
    const proposal = (await response.json()) as Proposal;
    expect(validateProposal(proposal)).toEqual([]);
    expect(proposal.environment).toBe(name);
  });

  it.each([
    ["an unknown name", "prod"],
    ["a name in another case", "LABS"],
    ["a value that is not text", 3],
  ])("in local dev mode gives 400 for an environment with %s", async (_name, value) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(LOCAL, { origin: VITE, raw: body({ environment: value }) }), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request" });
    expect(ai.calls).toEqual([]);
  });

  it("outside local dev mode ignores the environment in the body", async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(post(DEV, { raw: body({ environment: "live" }) }), env);
    expect(response.status).toBe(200);
    const proposal = (await response.json()) as Proposal;
    expect(proposal.environment).toBe("dev");
  });

  it.each([
    ["no Origin", DEV, null],
    ["another trusted SchemeServe origin", DEV, "https://other.dev.schemeserve.com"],
    ["no Origin in local mode", LOCAL, null],
    ["a remote origin in local mode", LOCAL, "http://example.com"],
    ["an HTTPS loopback origin in local mode", LOCAL, "https://127.0.0.1:5173"],
  ])("gives 403 for %s", async (_name, site, origin) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(site, { origin }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "forbidden_origin" });
    expect(ai.calls).toEqual([]);
  });

  it.each(["http://acme.dev.schemeserve.com", `${DEV}/`])("gives 401 for the untrusted origin %s, because the access check runs first", async (origin) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { origin }), env);
    expect(response.status).toBe(401);
    expect(ai.calls).toEqual([]);
  });

  it.each([
    ["not JSON", "{"],
    ["an array", "[]"],
    ["no message", JSON.stringify({ sources: [] })],
    ["an empty message", body({ message: "   " })],
    ["a message that is not a string", body({ message: 5 })],
    ["no sources", JSON.stringify({ message: "hi" })],
    ["sources that are not a list", body({ sources: {} })],
    ["an unknown top-level key", body({ extra: 1 })],
    ["a source with an unknown key", body({ sources: [{ ...SOURCE, email: "someone@example.com" }] })],
    ["a source with a values key", body({ sources: [{ ...SOURCE, values: { firstName: "A" } }] })],
    ["a source with an id", body({ sources: [{ ...SOURCE, id: "s9" }] })],
    ["a source with no name", body({ sources: [{ ...SOURCE, name: "" }] })],
    ["a source name longer than 80 characters", body({ sources: [{ ...SOURCE, name: "n".repeat(81) }] })],
    ["a source with an unknown environment", body({ sources: [{ ...SOURCE, environment: "prod" }] })],
    ["a source path with a query", body({ sources: [{ ...SOURCE, path: "/users/self?email=a" }] })],
    ["a source path that is not a path", body({ sources: [{ ...SOURCE, path: "users" }] })],
    ["a source with a bad readAt", body({ sources: [{ ...SOURCE, readAt: "yesterday" }] })],
    ["a size with a text value", body({ sources: [{ ...SOURCE, size: { fields: "Smith" } }] })],
    ["a size with a negative count", body({ sources: [{ ...SOURCE, size: { fields: -1 } }] })],
    ["a field name that looks like a value", body({ sources: [{ ...SOURCE, fields: ["someone@example.com"] }] })],
    ["fields that are not a list", body({ sources: [{ ...SOURCE, fields: "id" }] })],
    ["a source that is not an object", body({ sources: ["x"] })],
  ])("gives 400 for %s", async (_name, raw) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });

  it("accepts a source name of 80 characters", async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(post(DEV, { raw: body({ sources: [{ ...SOURCE, name: "n".repeat(80) }] }) }), env);
    expect(response.status).toBe(200);
  });

  it.each([
    ["text/plain", "text/plain"],
    ["no Content-Type", null],
    ["a form type", "application/x-www-form-urlencoded"],
    ["a JSON-like type", "application/jsonx"],
  ])("gives 415 for %s", async (_name, contentType) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { contentType }), env);
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ error: "unsupported_media_type" });
    expect(ai.calls).toEqual([]);
  });

  it.each(["application/json; charset=utf-8", "Application/JSON", "application/json;charset=UTF-8"])(
    "accepts the Content-Type %s",
    async (contentType) => {
      const { env } = makeEnv();
      const response = await worker.fetch(post(DEV, { contentType }), env);
      expect(response.status).toBe(200);
    },
  );

  it("gives 413 when Content-Length is above the limit, before it reads the body", async () => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { contentLength: String(256 * 1024 + 1) }), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too_large" });
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 for a large body with no Content-Length", async () => {
    const { env, ai } = makeEnv();
    const raw = body({ message: "x".repeat(256 * 1024) });
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  it("accepts a source with no fields list", async () => {
    const { env } = makeEnv();
    const { fields: _fields, ...source } = SOURCE;
    const response = await worker.fetch(post(DEV, { raw: body({ sources: [source] }) }), env);
    expect(response.status).toBe(200);
  });

  it.each(["GET", "PUT", "DELETE"])("gives 405 for %s", async (method) => {
    const { env } = makeEnv();
    const response = await worker.fetch(post(DEV, { method }), env);
    expect(response.status).toBe(405);
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(502), 502, "unavailable"],
    [platformError(504), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it("gives 502 bad-reply for a reply with no text", async () => {
    const { env } = makeEnv([{ reply: {} }]);
    const response = await worker.fetch(post(DEV), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "bad-reply" });
  });

  it("gives 502 no-binding when env.AI is absent", async () => {
    const { env } = makeEnv([], false);
    const response = await worker.fetch(post(LOCAL, { origin: VITE }), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "no-binding" });
  });
});

describe("act logging", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no message text, no model text, and no token to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const message = "Unique message text 4711";
    const modelText = "Unique model text 0815";
    const steps: FakeAiStep[] = [
      { reply: responseReply(modelText) },
      { error: platformError(502, modelText) },
      { error: platformError(429, modelText) },
      { reply: { response: { modelText } } },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) {
      await worker.fetch(post(DEV, { raw: body({ message }) }), env);
    }
    await worker.fetch(post(DEV, { raw: body({ message, extra: modelText }) }), env);

    const secrets = [message, modelText, token, ...token.split(".").filter((part) => part.length > 20)];
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of secrets) expect(text).not.toContain(value);
      }
    }
  });
});
