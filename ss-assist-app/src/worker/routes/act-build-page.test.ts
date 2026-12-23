import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { pageReplySchema } from "../../domain/build/spec-build";
import worker, { type Env } from "../index";
import { BUILD_PAGE_OUTPUT_NAME, buildPageMessages } from "../prompts/build-page";
import type { BuildPageReply } from "./act";

// The build-page task of the act route (slice 11 Task 21). The browser sends the name index of the set so far, the
// title of one page of the plan, and the text of that page's sections. The route calls GLM 5.3 once for slice 2
// operations, each with the section that it came from. Code checks the shape and the section ids. The browser applies
// the operations. The route stores nothing and makes no SchemeServe call. All values are synthetic.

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

const SECTIONS = [
  { id: "section-2", title: "1. Property details", text: "1. Property details\nAsk the year the building was built.\n" },
  { id: "section-3", title: "2. History", text: "2. History\nThe change history of this document.\n" },
];
const INDEX = { pages: [{ id: "Page1", title: "Proposer", postQuote: false }], formNames: ["ProposerName"] };

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "build-page", pageTitle: "Property", sections: SECTIONS, index: INDEX, ...overrides });
}

const ADD_PAGE = {
  op: "add-page",
  page: { questionPageId: "PageProperty", pageTitle: "Property", stubTitle: "Property", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
  after: "Page1",
};
const ADD_QUESTION = {
  op: "add-question",
  page: "PageProperty",
  after: null,
  question: { formName: "YearBuilt", controlType: "Number", text: "Year built", required: false, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
};

const REPLY = {
  operations: [
    { sectionId: "section-2", ...ADD_PAGE },
    { sectionId: "section-2", ...ADD_QUESTION },
  ],
  notBuilt: [{ sectionId: "section-3", reason: "The section is a change history." }],
};

const PARSED = {
  operations: [
    { sectionId: "section-2", change: ADD_PAGE },
    { sectionId: "section-2", change: ADD_QUESTION },
  ],
  notBuilt: REPLY.notBuilt,
};

function reply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

async function build(env: Env, raw = body()): Promise<{ status: number; result: BuildPageReply }> {
  const response = await worker.fetch(post(DEV, raw), env);
  return { status: response.status, result: (await response.json()) as BuildPageReply };
}

describe("POST /apps/assist/api/act, task build-page", () => {
  it("returns the operations, each with its section, and the sections that the page does not build", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ reply: PARSED, problems: [], model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  it("returns a table with its columns, each with its section", async () => {
    const flags = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    const column = { sectionId: "section-3", formName: "Name", controlType: "Text", text: "Name", required: false, options: [], ...flags };
    const table = {
      op: "add-table",
      page: "Page1",
      after: null,
      question: { formName: "Tenants", controlType: "MultiPage", text: "Tenant", required: false, ...flags, keyColumn: null, linkText: null, rowLimit: null, columns: [column] },
    };
    const { env } = makeEnv([reply({ operations: [{ sectionId: "section-2", ...table }], notBuilt: [] })]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: { operations: [{ sectionId: "section-2", change: table }], notBuilt: [] }, issues: [] });
  });

  it("calls GLM 5.3 once through response_format with strict on and the page's section ids in an enum, with no effort and no token cap", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    await build(env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format"]);
    expect(call.inputs.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: BUILD_PAGE_OUTPUT_NAME, schema: pageReplySchema(SECTIONS.map((section) => section.id)), strict: true },
    });
    expect(call.inputs.messages).toEqual(buildPageMessages({ pageTitle: "Property", sections: SECTIONS, index: INDEX }));
  });

  it("sends the text of the page's sections and the name index only", async () => {
    const { env, ai } = makeEnv([reply(REPLY)]);
    await build(env);
    const user = (ai.calls[0]!.inputs.messages as { content: string }[])[1]!.content;
    for (const section of SECTIONS) expect(user).toContain(JSON.stringify(section));
    const withQuestions = makeEnv([reply(REPLY)]);
    const response = await worker.fetch(post(DEV, body({ index: { ...INDEX, pages: [{ ...INDEX.pages[0], questions: [{ text: "Question text 5501" }] }] } })), withQuestions.env);
    expect(response.status).toBe(400);
    expect(withQuestions.ai.calls).toEqual([]);
  });

  it("gives a failed page for an operation with a section id that is not of the page, and puts no model id in the body", async () => {
    const { env } = makeEnv([reply({ operations: [{ sectionId: "Section 77", ...ADD_PAGE }, ...REPLY.operations], notBuilt: REPLY.notBuilt })]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result.reply).toBeNull();
    expect(result.problems).toEqual([{ kind: "unknown", place: "operation", index: 0 }]);
    expect(result.issues).toEqual([{ id: "act:build-page-unknown-section", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    expect(JSON.stringify(result)).not.toContain("Section 77");
  });

  it("gives a failed page for a section that has operations and is also not built", async () => {
    const { env } = makeEnv([reply({ ...REPLY, notBuilt: [...REPLY.notBuilt, { sectionId: "section-2", reason: "Notes." }] })]);
    const { result } = await build(env);
    expect(result.reply).toBeNull();
    expect(result.problems).toEqual([{ kind: "conflict", sectionId: "section-2" }]);
    expect(result.issues.map((issue) => issue.id)).toEqual(["act:build-page-section-conflict"]);
  });

  it("gives a failed page for a reply that builds nothing and gives no reason, so that the page can run again", async () => {
    const { env } = makeEnv([reply({ operations: [], notBuilt: [] })]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result.reply).toBeNull();
    expect(result.problems).toEqual([
      { kind: "missing", sectionId: "section-2" },
      { kind: "missing", sectionId: "section-3" },
    ]);
    expect(result.issues).toEqual([{ id: "act:build-page-missing-section", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it.each([
    ["no operations", { notBuilt: [] }],
    ["an extra field", { ...REPLY, note: "x" }],
    ["an operation that is not a slice 2 change", { operations: [{ sectionId: "section-2", op: "add-trigger" }], notBuilt: [] }],
    ["a slice 2 op that a build does not use", { operations: [{ sectionId: "section-2", op: "remove-question", formName: "ProposerName" }], notBuilt: [] }],
  ])("gives a failed page with one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([reply(value)]);
    const { status, result } = await build(env);
    expect(status).toBe(200);
    expect(result.reply).toBeNull();
    expect(result.problems).toEqual([]);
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
    ["no sections", body({ sections: [] })],
    ["a section with no text", body({ sections: [{ id: "section-2", title: "A" }] })],
    ["no index", JSON.stringify({ task: "build-page", pageTitle: "Property", sections: SECTIONS })],
    ["no page title", JSON.stringify({ task: "build-page", sections: SECTIONS, index: INDEX })],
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
    const sections = [{ id: "section-2", title: markers.title, text: markers.text }];
    const index = { pages: [{ id: "Page1", title: markers.title, postQuote: false }], formNames: [markers.name] };
    const raw = body({ pageTitle: markers.title, sections, index });
    const steps: FakeAiStep[] = [
      reply({ operations: [], notBuilt: [{ sectionId: "section-2", reason: markers.model }] }),
      reply({ operations: [{ sectionId: markers.model, ...ADD_PAGE }], notBuilt: [] }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, raw), env);
    await worker.fetch(post(DEV, body({ pageTitle: markers.title, sections, index, extra: 1 })), env);
    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
