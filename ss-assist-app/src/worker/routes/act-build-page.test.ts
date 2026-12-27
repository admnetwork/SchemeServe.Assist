import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { sectionReplySchema } from "../../domain/build/spec-build";
import worker, { type Env } from "../index";
import { BUILD_PAGE_OUTPUT_NAME, buildPageMessages } from "../prompts/build-page";
import type { BuildPageReply } from "./act";

// The build-page task of the act route (slice 11 Task 21). The browser sends the name index of the set so far, the
// title and the id of one page of the plan, and one section of that page (Task 28). The route calls GLM 5.3 once for
// slice 2 operations. Code checks the shape. The browser applies the operations. The route stores nothing and makes no
// SchemeServe call. All values are synthetic.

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

function makeEnv(steps: FakeAiStep[]): { env: Env; ai: FakeAi } {
  const ai = new FakeAi(steps);
  const env: Env = {
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  return { env, ai };
}

function post(site: string, raw: string, options: { origin?: string; token?: string } = {}): Request {
  const headers = new Headers({ "Content-Type": "application/json", Origin: options.origin ?? site });
  if (site !== LOCAL) headers.set("Cookie", `ss_access=${options.token ?? token}`);
  return new Request(`${site}${ACT}`, { method: "POST", headers, body: new TextEncoder().encode(raw) });
}

const SECTION = { title: "1. Property details", text: "1. Property details\nAsk the year the building was built.\n" };
const INDEX = { pages: [{ id: "Page1", title: "Proposer", questions: ["ProposerName"] }], otherNames: [] };

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "build-page", pageTitle: "Property", pageId: null, section: SECTION, index: INDEX, ...overrides });
}

const ADD_PAGE = {
  op: "add-page",
  page: { questionPageId: "PageProperty", pageTitle: "Property", stubTitle: "Property", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
};
const ADD_QUESTION = {
  op: "add-question",
  page: "PageProperty",
  question: { formName: "YearBuilt", controlType: "Number", text: "Year built", required: false, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
};

const REPLY = { operations: [ADD_PAGE, ADD_QUESTION], notBuilt: "The section also holds a rule." };

// The strict schema makes the model give "conditions" each time. The body of the route leaves out an empty list.
function reply(value: object): FakeAiStep {
  return { reply: choicesReply(JSON.stringify({ conditions: [], ...value })) };
}

async function build(env: Env, raw = body()): Promise<{ status: number; result: BuildPageReply }> {
  const response = await worker.fetch(post(DEV, raw), env);
  return { status: response.status, result: (await response.json()) as BuildPageReply };
}

describe("POST /apps/assist/api/act, task build-page", () => {
  it("returns the operations, and the reason for the part that the section does not build", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ reply: REPLY, model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  it("returns a table with its columns, and more columns for a table", async () => {
    const flags = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    const column = { formName: "Name", controlType: "Text", text: "Name", required: false, options: [], ...flags };
    const question = { formName: "Tenants", controlType: "MultiPage", text: "Tenant", required: false, ...flags, keyColumn: null, linkText: null, rowLimit: null, columns: [column] };
    const value = {
      operations: [
        { op: "add-table", page: "Page1", question },
        { op: "add-columns", formName: "Tenants", columns: [{ ...column, formName: "Email" }] },
      ],
      notBuilt: null,
    };
    const { env } = makeEnv([reply(value)]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: value, issues: [] });
  });

  it("ignores a need that the call could not name", async () => {
    const others = [{ id: "section-2", title: "Boats" }];
    const { env } = makeEnv([reply({ ...REPLY, needs: ["section-2", "section-9"] }), reply({ ...REPLY, needs: ["section-2"] }), reply({ operations: [], notBuilt: null, needs: ["section-2"] })]);
    expect((await build(env, body({ others }))).result.reply).toEqual({ ...REPLY, needs: ["section-2"] });
    expect((await build(env)).result.reply).toEqual(REPLY);
    expect((await build(env)).result.reply).toBeNull();
  });

  it("calls GLM 5.3 once through response_format with strict on, with no effort and no token cap", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    await build(env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format", "stream", "stream_options"]);
    expect(call.inputs.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: BUILD_PAGE_OUTPUT_NAME, schema: sectionReplySchema(null), strict: true },
    });
    expect(call.inputs.messages).toEqual(buildPageMessages({ pageTitle: "Property", pageId: null, section: SECTION, index: INDEX }));
  });

  it("sends the text of the section and the name index only", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    await build(env);
    const user = (ai.calls[0]!.inputs.messages as { content: string }[])[1]!.content;
    expect(user).toContain(JSON.stringify(SECTION));
    const withQuestions = makeEnv([reply(REPLY)]);
    const response = await worker.fetch(post(DEV, body({ index: { ...INDEX, pages: [{ ...INDEX.pages[0], questions: [{ text: "Question text 5501" }] }] } })), withQuestions.env);
    expect(response.status).toBe(400);
    expect(withQuestions.ai.calls).toEqual([]);
  });

  it.each([
    ["has no change", []],
    ["only adds the page", [ADD_PAGE]],
  ])("gives a failed section for a reply that %s and gives no reason, so that the section can run again", async (_name, operations) => {
    const { env } = makeEnv([reply({ operations, notBuilt: null })]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result.reply).toBeNull();
    expect(result.issues).toEqual([{ id: "act:build-page-empty", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("returns a reply that gives only a condition, so that the browser builds or records it", async () => {
    const value = { operations: [], conditions: [{ show: ["YearBuilt"], question: "ListedYN", test: "is", answers: ["Yes"] }], notBuilt: null };
    const { env } = makeEnv([reply(value)]);
    expect((await build(env)).result).toMatchObject({ reply: value, issues: [] });
  });

  it("returns a reply that only adds the page with its reason, so that the browser records the reason", async () => {
    const value = { operations: [ADD_PAGE], notBuilt: "The section holds rules." };
    const { env } = makeEnv([reply(value)]);
    expect((await build(env)).result).toMatchObject({ reply: value, issues: [] });
  });

  it.each([
    ["no operations", { notBuilt: null }],
    ["no conditions field", { ...REPLY, conditions: undefined }],
    ["an extra field", { ...REPLY, note: "x" }],
    ["an operation that is not a slice 2 change", { operations: [{ op: "add-trigger" }], notBuilt: null }],
    ["a slice 2 op that a build does not use", { operations: [{ op: "remove-question", formName: "ProposerName" }], notBuilt: null }],
  ])("gives a failed section with one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([reply(value)]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result.reply).toBeNull();
    expect(result.issues).toEqual([{ id: "act:unreadable-build-page", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives bad-reply for a reply that is not JSON", async () => {
    const { env } = makeEnv([{ reply: choicesReply("Here are the questions.") }]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    ["a time-out of the platform", Object.assign(new Error("The operation timed out."), { name: "TimeoutError" }), 502, "unavailable"],
    ["a gateway time-out", platformError(504), 502, "unavailable"],
    ["a rate limit", platformError(429), 429, "rate-limited"],
    ["another error", new Error("boom"), 502, "failed"],
  ] as const)("maps %s to its status and kind", async (_name, error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it.each([
    ["an extra field", body({ effort: "low" })],
    ["no section", body({ section: undefined })],
    ["a section with no text", body({ section: { title: "A" } })],
    ["no index", body({ index: undefined })],
    ["no page title", body({ pageTitle: undefined })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("gives 403 to a person outside the Assist groups, and calls no model", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    const users = await signToken(pair, validClaims({ MasterAccountId: "7", AccessGroup: "Users" }));
    const response = await worker.fetch(post(DEV, body(), { token: users }), env);
    expect(response.status).toBe(403);
    expect(ai.calls).toEqual([]);
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([reply(REPLY)]);
    expect((await worker.fetch(post(LOCAL, body(), { origin: VITE }), env)).status).toBe(200);
  });

  it("makes no other fetch, so it makes no SchemeServe call", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const { env } = makeEnv([reply(REPLY)]);
    await build(env);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("act privacy, task build-page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no section text, no title, no form name, and no model text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = { text: "Calloway text 6601", title: "Calloway page 6602", name: "CallowayName6603", model: "Unique model text 6604" };
    const section = { title: markers.title, text: markers.text };
    const index = { pages: [{ id: "Page1", title: markers.title, questions: [markers.name] }], otherNames: [markers.name] };
    const raw = body({ pageTitle: markers.title, section, index });
    const steps: FakeAiStep[] = [
      reply({ operations: [], notBuilt: markers.model }),
      reply({ operations: [{ ...ADD_PAGE, op: markers.model }], notBuilt: null }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, raw), env);
    await worker.fetch(post(DEV, body({ pageTitle: markers.title, section, index, extra: 1 })), env);
    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
