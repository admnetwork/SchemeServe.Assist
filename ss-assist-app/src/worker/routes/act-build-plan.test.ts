import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { planSchema } from "../../domain/build/spec-plan";
import worker, { type Env } from "../index";
import { BUILD_PLAN_OUTPUT_NAME, buildPlanMessages } from "../prompts/build-plan";
import type { BuildPlanReply } from "./act";

// The build-plan task of the act route (slice 11 Task 20). The browser sends the section ids and titles of a
// specification and the page titles of the reference set. The route calls GLM 5.3 once for a plan: pages, each with the
// sections that it reads, and the sections that no page reads, each with a reason. Code checks that every section is in
// exactly one place. The route stores nothing and makes no SchemeServe call. All values are synthetic.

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
    ASSETS: { fetch: async () => new Response("asset") },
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
  { id: "section-1", title: "Start" },
  { id: "section-2", title: "1. Property details" },
  { id: "section-3", title: "2. Cover" },
];
const PAGES = ["Proposer", "Risk Details"];

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "build-plan", sections: SECTIONS, pageTitles: PAGES, ...overrides });
}

const PLAN = {
  pages: [
    { title: "Risk Details", sectionIds: ["section-2"] },
    { title: "Cover", sectionIds: ["section-3"] },
  ],
  notUsed: [{ sectionId: "section-1", reason: "The section is a cover note." }],
};

function reply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

async function plan(env: Env, raw = body()): Promise<{ status: number; result: BuildPlanReply }> {
  const response = await worker.fetch(post(DEV, raw), env);
  return { status: response.status, result: (await response.json()) as BuildPlanReply };
}

describe("POST /apps/assist/api/act, task build-plan", () => {
  it("returns the plan when every section is in exactly one page or in notUsed", async () => {
    const { env, ai } = makeEnv([reply(PLAN)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ plan: PLAN, problems: [], model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  it("calls GLM 5.3 once through response_format with strict on and the section ids in an enum, with no effort and no token cap", async () => {
    const { env, ai } = makeEnv([reply(PLAN)]);
    await plan(env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format"]);
    expect(call.inputs.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: BUILD_PLAN_OUTPUT_NAME, schema: planSchema(SECTIONS.map((section) => section.id)), strict: true },
    });
    expect(call.inputs.messages).toEqual(buildPlanMessages({ sections: SECTIONS, pageTitles: PAGES }));
  });

  it("sends the titles only, never the text of a section", async () => {
    const { env, ai } = makeEnv([reply(PLAN)]);
    await plan(env);
    const sent = JSON.stringify(ai.calls[0]!.inputs);
    for (const section of SECTIONS) expect(sent).toContain(section.title);
    const withText = makeEnv([reply(PLAN)]);
    const response = await worker.fetch(post(DEV, body({ sections: [{ ...SECTIONS[0], text: "Body of the section 5501" }] })), withText.env);
    expect(response.status).toBe(400);
    expect(withText.ai.calls).toEqual([]);
  });

  it("gives a failed plan that names each section that the plan leaves out", async () => {
    const { env } = makeEnv([reply({ pages: [{ title: "Cover", sectionIds: ["section-3"] }], notUsed: [] })]);
    const { status, result } = await plan(env);
    expect(status).toBe(200);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([
      { kind: "missing", sectionId: "section-1" },
      { kind: "missing", sectionId: "section-2" },
    ]);
    expect(result.issues).toEqual([{ id: "act:plan-missing-section", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives a failed plan for a section in two places", async () => {
    const { env } = makeEnv([reply({ ...PLAN, pages: [...PLAN.pages, { title: "Extra", sectionIds: ["section-2"] }] })]);
    const { result } = await plan(env);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([{ kind: "duplicate", sectionId: "section-2" }]);
    expect(result.issues.map((issue) => issue.id)).toEqual(["act:plan-duplicate-section"]);
  });

  it("gives a failed plan for an id that is not a section, and puts no model id in the body", async () => {
    const { env } = makeEnv([reply({ ...PLAN, pages: [{ title: "Risk Details", sectionIds: ["section-2", "Section 77"] }, PLAN.pages[1]] })]);
    const { result } = await plan(env);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([{ kind: "unknown", place: "page", index: 0 }]);
    expect(result.issues.map((issue) => issue.id)).toEqual(["act:plan-unknown-section"]);
    expect(JSON.stringify(result)).not.toContain("Section 77");
  });

  it("gives a failed plan for a plan with no page", async () => {
    const { env } = makeEnv([reply({ pages: [], notUsed: SECTIONS.map((section) => ({ sectionId: section.id, reason: "Notes." })) })]);
    const { status, result } = await plan(env);
    expect(status).toBe(200);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([{ kind: "no-pages" }]);
    expect(result.issues).toEqual([{ id: "act:plan-no-pages", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives a failed plan for two pages with the same title, with case and white space ignored", async () => {
    const pages = [
      { title: "Cover", sectionIds: ["section-2"] },
      { title: " cover ", sectionIds: ["section-3"] },
    ];
    const { env } = makeEnv([reply({ pages, notUsed: [PLAN.notUsed[0]] })]);
    const { result } = await plan(env);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([{ kind: "duplicate-page", index: 1 }]);
    expect(result.issues).toEqual([{ id: "act:plan-duplicate-page", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives one issue for each kind of problem", async () => {
    const { env } = makeEnv([reply({ pages: [{ title: "Cover", sectionIds: ["section-3", "section-3", "x"] }], notUsed: [] })]);
    const { result } = await plan(env);
    expect(result.issues.map((issue) => issue.id)).toEqual(["act:plan-unknown-section", "act:plan-duplicate-section", "act:plan-missing-section"]);
    expect(result.issues.every((issue) => issue.blocking)).toBe(true);
  });

  it.each([
    ["no pages", { notUsed: [] }],
    ["an extra field", { ...PLAN, note: "x" }],
    ["a page with no section", { pages: [{ title: "Cover", sectionIds: [] }], notUsed: [] }],
    ["a not-used section with no reason", { pages: [], notUsed: [{ sectionId: "section-1", reason: "" }] }],
  ])("gives a failed plan with one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([reply(value)]);
    const { status, result } = await plan(env);
    expect(status).toBe(200);
    expect(result.plan).toBeNull();
    expect(result.problems).toEqual([]);
    expect(result.issues).toEqual([{ id: "act:unreadable-plan", title: expect.any(String), reason: expect.any(String), blocking: true }]);
  });

  it("gives bad-reply for a reply that is not JSON", async () => {
    const { env } = makeEnv([{ reply: choicesReply("Here is the plan.") }]);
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
    ["a section id that code does not give", body({ sections: [{ id: "1", title: "Start" }] })],
    ["no page titles", JSON.stringify({ task: "build-plan", sections: SECTIONS })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([reply(PLAN)]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("gives 403 to a person outside the Assist groups, and calls no model", async () => {
    const { env, ai } = makeEnv([reply(PLAN)]);
    const users = await signToken(pair, validClaims({ MasterAccountId: "7", AccessGroup: "Users" }));
    const response = await worker.fetch(post(DEV, body(), { token: users }), env);
    expect(response.status).toBe(403);
    expect(ai.calls).toEqual([]);
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([reply(PLAN)]);
    expect((await worker.fetch(post(LOCAL, body(), { origin: VITE }), env)).status).toBe(200);
  });

  it("makes no other fetch, so it makes no SchemeServe call", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const { env } = makeEnv([reply(PLAN)]);
    await plan(env);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("act privacy, task build-plan", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no section title, no page title, and no model text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = { section: "Calloway section 6601", page: "Calloway page 6602", model: "Unique model text 6603" };
    const raw = body({ sections: [{ id: "section-1", title: markers.section }], pageTitles: [markers.page] });
    const steps: FakeAiStep[] = [
      reply({ pages: [{ title: markers.model, sectionIds: ["section-1"] }], notUsed: [] }),
      reply({ pages: [{ title: markers.model, sectionIds: [markers.model] }], notUsed: [] }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, raw), env);
    await worker.fetch(post(DEV, body({ sections: [{ id: "section-1", title: markers.section }], pageTitles: [markers.page], extra: 1 })), env);
    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
