import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { EXTRACTION_SCHEMA } from "../../domain/ingest/mapping-schema";
import worker, { type Env } from "../index";
import { EXTRACT_FACTS_OUTPUT_NAME, extractFactsMessages } from "../prompts/extract-facts";
import { MAX_SUBMISSION_CHARS, type ExtractFactsReply } from "./act";

// The extract-facts task of the act route (slice 5 Task 9b, Nic's decision of 2026-11-27: extract once). GLM 5.3 gets
// the submission alone and gives the facts. Code gives each fact its id and drops a fact whose quote is not in the
// submission. All names and values are synthetic.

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

function makeEnv(steps: FakeAiStep[], withAi = true): { env: Env; ai: FakeAi } {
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

function post(site: string, raw: string, options: { origin?: string; cookie?: string | null } = {}): Request {
  const headers = new Headers({ "Content-Type": "application/json", Origin: options.origin ?? site });
  const cookie = options.cookie === undefined ? (site === LOCAL ? null : token) : options.cookie;
  if (cookie !== null) headers.set("Cookie", `ss_access=${cookie}`);
  return new Request(`${site}${ACT}`, { method: "POST", headers, body: new TextEncoder().encode(raw) });
}

const SUBMISSION = "Synthetic broker submission.\nCover starts on 1 June 2026. The property is a detached house.";

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "extract-facts", submission: SUBMISSION, ...overrides });
}

const EXTRACTION = {
  facts: [
    { quote: "Cover starts on 1 June 2026", value: "1 June 2026", label: "Start date" },
    { quote: "A quote that the submission does not hold", value: "x", label: null },
    { quote: "a detached house", value: "detached house", label: null },
  ],
};

function reply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

describe("POST /apps/assist/api/act, task extract-facts", () => {
  it("returns the facts with ids made by code, drops a fact whose quote is not in the submission, and reports its place", async () => {
    const { env, ai } = makeEnv([reply(EXTRACTION)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const result = (await response.json()) as ExtractFactsReply;
    expect(result.facts).toEqual([
      { id: "fact-1", topic: "submission", label: "Start date", value: "1 June 2026", source: "submission", quote: "Cover starts on 1 June 2026" },
      { id: "fact-2", topic: "submission", label: "detached house", value: "detached house", source: "submission", quote: "a detached house" },
    ]);
    // Task 9j: the drop gives the quote and the value, so that the UI can list what code dropped.
    expect(result.dropped).toEqual([{ index: 1, reason: "quote-not-found", quote: "A quote that the submission does not hold", value: "x" }]);
    expect(result).toMatchObject({ model: MODEL, durationMs: expect.any(Number), issues: [] });
    expect(ai.calls).toHaveLength(1);
  });

  // 2026-12-02: a reply gave each "£" as "Â£" (UTF-8 read as Latin-1). Code repairs the reply before the quote check,
  // and the body counts the repaired texts.
  it("repairs model text with broken encoding before the quote check, and counts the repaired texts", async () => {
    const submission = "Synthetic broker submission.\nBuildings sum insured: £250,000.";
    const { env } = makeEnv([reply({ facts: [{ quote: "Buildings sum insured: Â£250,000", value: "Â£250,000", label: null }] })]);
    const response = await worker.fetch(post(DEV, body({ submission })), env);
    const result = (await response.json()) as ExtractFactsReply;
    expect(result.facts).toEqual([{ id: "fact-1", topic: "submission", label: "£250,000", value: "£250,000", source: "submission", quote: "Buildings sum insured: £250,000" }]);
    expect(result.dropped).toEqual([]);
    expect(result.repaired).toEqual([{ index: 0, before: "Buildings sum insured: Â£250,000", after: "Buildings sum insured: £250,000" }]);
  });

  it("sends the submission alone, with response_format, strict on, the extraction schema, effort high, and no token cap", async () => {
    const { env, ai } = makeEnv([reply(EXTRACTION)]);
    await worker.fetch(post(DEV, body()), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "reasoning_effort", "response_format"]);
    expect(call.inputs.reasoning_effort).toBe("high");
    expect(call.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: EXTRACT_FACTS_OUTPUT_NAME, schema: EXTRACTION_SCHEMA, strict: true } });
    expect(call.inputs.messages).toEqual(extractFactsMessages(SUBMISSION));
  });

  it.each([
    ["an id from the model", { facts: [{ id: "scheme-71616", quote: "a detached house", value: "x" }] }],
    ["an extra field", { ...EXTRACTION, dispositions: [] }],
    ["no facts", {}],
  ])("returns no facts and one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([reply(value)]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(200);
    const text = await response.text();
    const result = JSON.parse(text) as ExtractFactsReply;
    expect(result.facts).toBeNull();
    expect(result.issues).toEqual([{ id: "act:unreadable-facts", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    expect(text).not.toContain("71616");
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(504), 502, "unavailable"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, body()), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it.each([
    ["an extra field", body({ context: {} })],
    ["no submission", JSON.stringify({ task: "extract-facts" })],
    ["a blank submission", body({ submission: " " })],
    ["a submission above its limit", body({ submission: "a".repeat(MAX_SUBMISSION_CHARS + 1) })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([reply(EXTRACTION)]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  // T9d (Nic, 2026-11-27): the route sets the effort high. A body cannot set the effort.
  it.each([
    ["effort", { effort: "low" }],
    ["reasoning_effort", { reasoning_effort: "low" }],
  ])("gives 400 for a body with %s, calls no model, and sends reasoning_effort high on a plain call", async (_name, overrides) => {
    const { env, ai } = makeEnv([reply(EXTRACTION)]);
    expect((await worker.fetch(post(DEV, body(overrides)), env)).status).toBe(400);
    expect(ai.calls).toEqual([]);
    expect((await worker.fetch(post(DEV, body()), env)).status).toBe(200);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs.reasoning_effort).toBe("high");
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([reply(EXTRACTION)]);
    expect((await worker.fetch(post(LOCAL, body(), { origin: VITE }), env)).status).toBe(200);
  });
});

describe("act privacy, task extract-facts", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no field of the submission or a fact, and no model text, to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = { submission: "Unique submission text Calloway 4201", fact: "Unique fact value 4202", model: "Unique model text 4203" };
    const steps: FakeAiStep[] = [
      reply({ facts: [{ quote: markers.submission, value: markers.fact, label: markers.fact }] }),
      reply({ facts: [], extra: markers.model }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, body({ submission: markers.submission })), env);
    await worker.fetch(post(DEV, body({ submission: markers.submission, extra: markers.fact })), env);
    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
