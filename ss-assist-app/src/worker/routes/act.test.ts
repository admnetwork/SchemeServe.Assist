import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, responseReply, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { validSet } from "../../../test/question-set-builder";
import e1LookupsJson from "../../../eval/e1/lookups.json";
import e1InsurersJson from "../../../eval/e1/insurers.json";
import e1SetJson from "../../../eval/e1/question-set.json";
import { curatedContext, type CuratedContext } from "../../domain/change/context";
import type { DataLookup } from "../../domain/change/lookups";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import type { Proposal } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { validateProposal } from "../../domain/validate-proposal";
import worker, { type Env } from "../index";
import { oneChangeFixedPart } from "../prompts/one-change";
import { rulesRequestFixedPart } from "../prompts/rules-request";
import { NOT_UNDERSTOOD_REASON_MAX } from "../../domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";
import { MAX_BODY_BYTES } from "./act";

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
    expect(proposal.action.evidence).toEqual([{ kind: "model-reply", quote: "You said hello." }]);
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

  it("has one body limit of 10 MiB for every task", () => {
    expect(MAX_BODY_BYTES).toBe(10 * 1024 * 1024);
  });

  it("gives 413 when Content-Length is above the limit, before it reads the body", async () => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { contentLength: String(10 * 1024 * 1024 + 1) }), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too_large" });
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 for a large body with no Content-Length", async () => {
    const { env, ai } = makeEnv();
    const raw = body({ message: "x".repeat(10 * 1024 * 1024) });
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 for a chunked body with no Content-Length, and stops the read when the count passes the limit", async () => {
    const { env, ai } = makeEnv();
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    let pulls = 0;
    // An endless stream of 1 MiB chunks. A route that buffers the whole body before the check never ends.
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(chunk);
      },
    });
    const request = new Request(`${DEV}${ACT}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: DEV, Cookie: `ss_access=${token}` },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(request.headers.get("Content-Length")).toBeNull();
    const response = await worker.fetch(request, env);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too_large" });
    expect(pulls).toBeLessThanOrEqual(13);
    expect(ai.calls).toEqual([]);
  });

  it("reads an echo body above the old limit of 256 KiB, and then applies the message limit", async () => {
    const { env, ai } = makeEnv();
    const raw = body({ message: "x".repeat(256 * 1024) });
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request" });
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

// The scheme-edit task. Spec: docs/specs/doing/slice-2-scheme-edit.md, "worker" and "Contracts".
// All names and values are synthetic.

const EDIT_REQUEST = "Add a vehicle make question after ShopName.";
const EDIT_LOOKUPS: DataLookup[] = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
];
const CHANGE = { op: "update-question", formName: "ShopName", field: "required", value: false };

function editContext(): CuratedContext {
  return curatedContext(validSet(), EDIT_LOOKUPS, EDIT_REQUEST);
}

function editBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "scheme-edit", request: EDIT_REQUEST, context: editContext(), ...overrides });
}

function changeReply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

function e1Set() {
  const parsed = parseQuestionSet(e1SetJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

// The context size of the E1 set, in bytes of the act body, measured on 2026-11-26. Each page has its post-quote mark.
// Since plan Task 15, the context also holds the risk group names with their insurer names, and the E1 insurer names.
const E1_BODY_BYTES = 12_824;

describe("POST /apps/assist/api/act, task scheme-edit", () => {
  it("returns the parsed changes, the model id, and the duration, and applies nothing", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ changes: [CHANGE], model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  // Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23.
  it("returns more than one change in the order of the model reply", async () => {
    const addPage = { op: "add-page", page: { questionPageId: "PageClaims", pageTitle: "Claims", stubTitle: "Claims", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true }, after: null };
    const addQuestion = {
      op: "add-question",
      page: "PageClaims",
      after: null,
      question: { formName: "ClaimsLastFiveYears", controlType: "YesNo", text: "Any claims in the last five years?", required: true, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
    };
    const { env } = makeEnv([changeReply({ changes: [addPage, addQuestion] })]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ changes: [addPage, addQuestion], issues: [] });
  });

  it("sends response_format with strict on and the schema of the list of changes, with no token cap and no reasoning setting", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    await worker.fetch(post(DEV, { raw: editBody() }), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format"]);
    expect(call.inputs.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "one_change", schema: CHANGES_SCHEMA, strict: true },
    });
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort", "reasoning", "tools", "tool_choice"]) {
      expect(call.inputs).not.toHaveProperty(key);
    }
  });

  it("sends the fixed part first, then the curated set, the risk groups, the insurers, the lookup shortlist, and the request", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    await worker.fetch(post(DEV, { raw: editBody() }), env);
    const messages = ai.calls[0]!.inputs.messages as { role: string; content: string }[];
    expect(messages).toEqual([
      { role: "system", content: oneChangeFixedPart() },
      {
        role: "user",
        content:
          `The question set:\n${JSON.stringify(editContext().pages)}\n\n` +
          `The risk groups, each with the name of its insurer (null when it has none or Assist cannot name it):\n${JSON.stringify(editContext().riskGroups)}\n\n` +
          `The insurers of the scheme:\nThe insurer list is not loaded yet. Give the insurer name as the request gives it.\n\n` +
          `The data lookups whose names share a word with the request:\n${JSON.stringify([{ id: "41", name: "Vehicle Makes" }])}\n\n` +
          `The request:\n${EDIT_REQUEST}`,
      },
    ]);
  });

  it("reads the changes that the platform gives as a response object", async () => {
    const { env } = makeEnv([{ reply: { response: { changes: [CHANGE] } } }]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ changes: [CHANGE], issues: [] });
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const response = await worker.fetch(post(LOCAL, { origin: VITE, raw: editBody() }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ changes: [CHANGE] });
  });

  it.each([
    ["an unknown op", { changes: [{ op: "rename-question", formName: "ShopName" }] }],
    ["a value of the wrong type", { changes: [{ ...CHANGE, value: "no" }] }],
    ["an extra field", { changes: [{ ...CHANGE, riskGroup: "Main" }] }],
    ["no formName", { changes: [{ op: "remove-question" }] }],
    ["a second change that does not parse", { changes: [CHANGE, { op: "rename-question", formName: "ShopName" }] }],
    ["an empty list", { changes: [] }],
    ["one change with no list", CHANGE],
    ["an extra field beside the list", { changes: [CHANGE], riskGroup: "Main" }],
  ])("gives a blocking issue in plain words and no change for a reply with %s", async (_name, value) => {
    const { env } = makeEnv([changeReply(value)]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(200);
    const reply = (await response.json()) as { changes: unknown; model: string; durationMs: number; issues: Record<string, unknown>[] };
    expect(reply.changes).toEqual([]);
    expect(reply.model).toBe(MODEL);
    expect(reply.durationMs).toEqual(expect.any(Number));
    expect(reply.issues).toEqual([{ id: "act:unreadable-change", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    // The issue holds fixed text only: no op, field, or value from the reply.
    const text = JSON.stringify(reply.issues);
    for (const part of ["rename-question", "riskGroup", "Main", "$."]) expect(text).not.toContain(part);
  });

  it("gives 502 bad-reply for a reply that is not a JSON object", async () => {
    const { env } = makeEnv([{ reply: choicesReply("Here is the change: none") }]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(502), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, { raw: editBody() }), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it.each([
    ["an unknown task", editBody({ task: "remove-all" })],
    ["a task that is not text", editBody({ task: 1 })],
    ["no request", JSON.stringify({ task: "scheme-edit", context: editContext() })],
    ["an empty request", editBody({ request: "  " })],
    ["a request that is not text", editBody({ request: 3 })],
    ["a request longer than 20,000 characters", editBody({ request: "x".repeat(20_001) })],
    ["no context", JSON.stringify({ task: "scheme-edit", request: EDIT_REQUEST })],
    ["a context that is not an object", editBody({ context: "set" })],
    // Since plan Task 15, a risk group holds its name and its insurer name only.
    ["a risk group with its modifiers", editBody({ context: { ...editContext(), riskGroups: [{ name: "Main", insurer: null, modifiers: [] }] } })],
    ["a risk group with an insurer id", editBody({ context: { ...editContext(), riskGroups: [{ name: "Main", insurer: 7 }] } })],
    ["insurer ids", editBody({ context: { ...editContext(), insurers: { read: true, names: [], ids: [7] } } })],
    [
      "a question with a risk group",
      editBody({ context: { ...editContext(), pages: [{ ...editContext().pages[0], questions: [{ ...editContext().pages[0]!.questions[0], riskGroup: "Main" }] }] } }),
    ],
    ["sources beside the context", editBody({ sources: [SOURCE] })],
    ["a message beside the request", editBody({ message: "hi" })],
    ["an environment", editBody({ environment: "dev" })],
    ["an unknown top-level key", editBody({ extra: 1 })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });

  it("reads a body above the old limit of 256 KiB", async () => {
    const { env } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const context = editContext();
    context.pages[0]!.questions[0]!.helpText = "h".repeat(300 * 1024);
    const raw = editBody({ context });
    expect(new TextEncoder().encode(raw).length).toBeGreaterThan(256 * 1024);
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(200);
  });

  it("gives 413 for a scheme-edit body above 10 MiB", async () => {
    const { env, ai } = makeEnv();
    const context = editContext();
    context.pages[0]!.questions[0]!.helpText = "h".repeat(10 * 1024 * 1024);
    const response = await worker.fetch(post(DEV, { raw: editBody({ context }) }), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  // The GLM 5.3 window is 1,048,576 tokens (docs/specs/doing/model-analysis.md). The route estimates 1 token for each
  // 3 bytes of UTF-8 in the full prompt, so a prompt above 3,145,728 bytes gives 413.
  it("gives 413 and calls no model when the estimate of the prompt is above the model window", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const context = editContext();
    context.pages[0]!.questions[0]!.helpText = "h".repeat(3 * 1024 * 1024);
    const response = await worker.fetch(post(DEV, { raw: editBody({ context }) }), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "too_large_for_model", message: "The question set is too large for one model call." });
    expect(ai.calls).toEqual([]);
  });

  it("counts bytes, not characters, in the estimate", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const context = editContext();
    // 1,100,000 characters of 3 bytes each: about 3.3 MB, which is above the window by the estimate.
    context.pages[0]!.questions[0]!.helpText = "€".repeat(1_100_000);
    const response = await worker.fetch(post(DEV, { raw: editBody({ context }) }), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  it("sends a prompt whose estimate is just below the model window", async () => {
    const { env, ai } = makeEnv([changeReply({ changes: [CHANGE] })]);
    const context = editContext();
    context.pages[0]!.questions[0]!.helpText = "h".repeat(3 * 1024 * 1024 - 64 * 1024);
    const response = await worker.fetch(post(DEV, { raw: editBody({ context }) }), env);
    expect(response.status).toBe(200);
    expect(ai.calls).toHaveLength(1);
  });

  it("records the size of the act body for the E1 set, which is far below the limit", () => {
    const request = "Add a question for the vehicle make.";
    const context = curatedContext(e1Set(), e1LookupsJson as DataLookup[], request, { status: "loaded", list: e1InsurersJson });
    const bytes = new TextEncoder().encode(JSON.stringify({ task: "scheme-edit", request, context })).length;
    expect(bytes).toBe(E1_BODY_BYTES);
    expect(bytes).toBeLessThan(MAX_BODY_BYTES / 100);
  });
});

describe("act logging, task scheme-edit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no field of the context or the request to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = {
      request: "Unique request 1001",
      title: "Unique page title 1002",
      formName: "UniqueFormName1003",
      text: "Unique question text 1004",
      helpText: "Unique help text 1005",
      infoText: "Unique info text 1006",
      option: "Unique option value 1007",
      lookup: "Unique lookup name 1008",
      model: "Unique model text 1009",
    };
    const context = curatedContext(validSet(), [], "x");
    const page = context.pages[0]!;
    page.title = markers.title;
    page.questions[1] = {
      ...page.questions[1]!,
      formName: markers.formName,
      text: markers.text,
      helpText: markers.helpText,
      infoText: markers.infoText,
      options: [{ key: "K1", value: markers.option }],
    };
    context.lookups = { shortlist: [{ id: "77", name: markers.lookup }], sent: 1, total: 1 };
    const raw = JSON.stringify({ task: "scheme-edit", request: markers.request, context });
    const steps: FakeAiStep[] = [
      changeReply({ op: "remove-question", formName: markers.formName }),
      changeReply({ op: "remove-question", formName: markers.formName, note: markers.model }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: platformError(429, markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, { raw }), env);
    // A body that the boundary refuses.
    await worker.fetch(post(DEV, { raw: JSON.stringify({ task: "scheme-edit", request: markers.request, context, extra: markers.model }) }), env);

    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of Object.values(markers)) expect(text).not.toContain(value);
      }
    }
  });
});

// The rules-request task. Spec: docs/specs/doing/slice-3-rules-view.md, "Requests in words" and "worker".
// All names and ids are synthetic.

const RULES_REQUEST = "Compare North Insurer with South Insurer.";
const RULES_CONTEXT = {
  schemeId: 101,
  insurers: [
    { id: 0, name: "Any insurer" },
    { id: 501, name: "North Insurer" },
    { id: 502, name: "South Insurer" },
  ],
  recordTypes: ["All", "Renewal"],
  statuses: ["Quotation", "On Cover"],
  formNames: ["SumInsured", "BrokerEmail"],
};
const VIEW_REQUEST = { kind: "compare-insurers", left: 501, right: 502 };

function rulesBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "rules-request", request: RULES_REQUEST, context: RULES_CONTEXT, ...overrides });
}

describe("POST /apps/assist/api/act, task rules-request", () => {
  it("returns the parsed view request, the model id, and the duration for a valid reply", async () => {
    const { env, ai } = makeEnv([changeReply(VIEW_REQUEST)]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ request: VIEW_REQUEST, model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  it("returns a not-understood reply with the model's reason, which the browser shows in its fixed template", async () => {
    const reply = { kind: "not-understood", reason: "Assist cannot change a rule." };
    const { env } = makeEnv([changeReply(reply)]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(await response.json()).toMatchObject({ request: reply, issues: [] });
  });

  it("does not check the ids against the context: an insurer id that is not in the context still parses", async () => {
    // The browser runs checkViewRequest with the rule ids and the other scheme ids, which the Worker never gets.
    const reply = { kind: "compare-insurers", left: 501, right: 999 };
    const { env } = makeEnv([changeReply(reply)]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(await response.json()).toMatchObject({ request: reply, issues: [] });
  });

  it("sends response_format with strict on and the view request schema, with no token cap and no reasoning setting", async () => {
    const { env, ai } = makeEnv([changeReply(VIEW_REQUEST)]);
    await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format"]);
    expect(call.inputs.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "view_request", schema: VIEW_REQUEST_SCHEMA, strict: true },
    });
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort", "reasoning", "tools", "tool_choice"]) {
      expect(call.inputs).not.toHaveProperty(key);
    }
  });

  it("sends the fixed part first, then the context, then the request", async () => {
    const { env, ai } = makeEnv([changeReply(VIEW_REQUEST)]);
    await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    const messages = ai.calls[0]!.inputs.messages as { role: string; content: string }[];
    expect(messages).toEqual([
      { role: "system", content: rulesRequestFixedPart() },
      { role: "user", content: `The context of the open scheme:\n${JSON.stringify(RULES_CONTEXT)}\n\nThe request:\n${RULES_REQUEST}` },
    ]);
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([changeReply(VIEW_REQUEST)]);
    const response = await worker.fetch(post(LOCAL, { origin: VITE, raw: rulesBody() }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ request: VIEW_REQUEST });
  });

  it.each([
    ["an unknown kind", { kind: "delete-rule", ruleId: 7 }],
    ["an extra field", { ...VIEW_REQUEST, note: "Also switch off rule 7" }],
    ["a missing field", { kind: "compare-insurers", left: 501 }],
    ["an id that is text", { kind: "open-rule", ruleId: "7" }],
    ["a filter with no field", { kind: "filter" }],
    ["a reason above the limit", { kind: "not-understood", reason: "r".repeat(NOT_UNDERSTOOD_REASON_MAX + 1) }],
  ])("gives a blocking issue in plain words and no request for a reply with %s", async (_name, value) => {
    const { env } = makeEnv([changeReply(value)]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(response.status).toBe(200);
    const reply = (await response.json()) as { request: unknown; model: string; durationMs: number; issues: Record<string, unknown>[] };
    expect(reply.request).toBeNull();
    expect(reply.model).toBe(MODEL);
    expect(reply.durationMs).toEqual(expect.any(Number));
    expect(reply.issues).toEqual([{ id: "act:unreadable-request", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    // The issue holds fixed text only: no kind, field, or value from the reply.
    const text = JSON.stringify(reply.issues);
    for (const part of ["delete-rule", "note", "switch off", "rrrr", "$."]) expect(text).not.toContain(part);
  });

  it("gives 502 bad-reply for a reply that is not a JSON object", async () => {
    const { env } = makeEnv([{ reply: choicesReply("I would compare the two insurers.") }]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(502), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it("gives 502 no-binding when env.AI is absent", async () => {
    const { env } = makeEnv([], false);
    const response = await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "no-binding" });
  });

  // The body holds the request text and the curated context only: no rule body, no case, and no answer.
  it.each([
    ["rule bodies beside the context", rulesBody({ rules: [{ ruleId: 7, conditions: [], actions: [] }] })],
    ["a case beside the context", rulesBody({ case: { caseRecordId: 9001 } })],
    ["answers beside the context", rulesBody({ answers: [{ formName: "SumInsured", value: "250000" }] })],
    ["rule bodies in the context", rulesBody({ context: { ...RULES_CONTEXT, rules: [{ ruleId: 7 }] } })],
    ["a case in the context", rulesBody({ context: { ...RULES_CONTEXT, case: { caseRecordId: 9001 } } })],
    ["answers in the context", rulesBody({ context: { ...RULES_CONTEXT, answers: [] } })],
    ["rule ids in the context", rulesBody({ context: { ...RULES_CONTEXT, ruleIds: [7] } })],
    ["other scheme ids in the context", rulesBody({ context: { ...RULES_CONTEXT, otherSchemeIds: [102] } })],
    ["an insurer with its rules", rulesBody({ context: { ...RULES_CONTEXT, insurers: [{ id: 501, name: "North Insurer", rules: [] }] } })],
    ["a form name that is an object", rulesBody({ context: { ...RULES_CONTEXT, formNames: [{ formName: "SumInsured", answer: "250000" }] } })],
    ["no context", JSON.stringify({ task: "rules-request", request: RULES_REQUEST })],
    ["a context that is not an object", rulesBody({ context: "scheme 101" })],
    ["no request", JSON.stringify({ task: "rules-request", context: RULES_CONTEXT })],
    ["an empty request", rulesBody({ request: "  " })],
    ["a request that is not text", rulesBody({ request: 3 })],
    ["a request longer than 20,000 characters", rulesBody({ request: "x".repeat(20_001) })],
    ["sources beside the context", rulesBody({ sources: [SOURCE] })],
    ["an environment", rulesBody({ environment: "dev" })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv();
    const response = await worker.fetch(post(DEV, { raw }), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });

  it("sends the model only the request text and the fields of the curated context", async () => {
    const { env, ai } = makeEnv([changeReply(VIEW_REQUEST)]);
    await worker.fetch(post(DEV, { raw: rulesBody() }), env);
    const user = (ai.calls[0]!.inputs.messages as { role: string; content: string }[])[1]!.content;
    const sent = JSON.parse(user.slice(user.indexOf("{"), user.indexOf("\n\nThe request:"))) as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["schemeId", "insurers", "recordTypes", "statuses", "formNames"]);
  });

  it("gives 413 and calls no model when the estimate of the prompt is above the model window", async () => {
    const { env, ai } = makeEnv([changeReply(VIEW_REQUEST)]);
    const formNames = Array.from({ length: 33_000 }, (_, index) => `F${String(index).padStart(5, "0")}${"x".repeat(90)}`);
    const response = await worker.fetch(post(DEV, { raw: rulesBody({ context: { ...RULES_CONTEXT, formNames } }) }), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too_large_for_model" });
    expect(ai.calls).toEqual([]);
  });
});

describe("act logging, task rules-request", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no field of the context, no request text, and no model text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = {
      request: "Unique rules request 2001",
      insurer: "Unique insurer name 2002",
      recordType: "Unique record type 2003",
      status: "Unique status 2004",
      formName: "UniqueFormName2005",
      model: "Unique model text 2006",
    };
    const schemeId = 7_654_321;
    const insurerId = 8_765_432;
    const context = {
      schemeId,
      insurers: [{ id: insurerId, name: markers.insurer }],
      recordTypes: [markers.recordType],
      statuses: [markers.status],
      formNames: [markers.formName],
    };
    const raw = JSON.stringify({ task: "rules-request", request: markers.request, context });
    const steps: FakeAiStep[] = [
      changeReply({ kind: "filter", insurer: insurerId, status: markers.status }),
      changeReply({ kind: "search", text: markers.formName, note: markers.model }),
      changeReply({ kind: "not-understood", reason: markers.model }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: platformError(429, markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, { raw }), env);
    // A body that the boundary refuses.
    await worker.fetch(post(DEV, { raw: JSON.stringify({ task: "rules-request", request: markers.request, context: { ...context, rules: [markers.model] } }) }), env);

    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), String(schemeId), String(insurerId)]) expect(text).not.toContain(value);
      }
    }
  });
});
