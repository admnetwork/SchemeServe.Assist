import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, clefChoiceReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { CLEF } from "../decision";
import worker, { type Env } from "../index";
import { CHOOSE_OPTION_MAX_OPTIONS } from "../prompts/choose-option";
import type { ChooseOptionReply } from "./act";

// The choose-option task of the act route (slice 5 Task 9, spec A4). Clef proposes one option for a value that fits
// no option, or the answer of a gate. It gets one fact value and one option list, or one gate with its evidence.
// All names and values are synthetic.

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

const OPTIONS = ["Slate", "Thatch - Reed", "Thatch - Fibre"];

function misfitBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "choose-option", kind: "misfit", question: "Roof construction", value: "Long straw thatch", evidence: "Main roof | Long straw thatch", options: OPTIONS, ...overrides });
}

function gateBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "choose-option", kind: "gate", question: "Loss of rent cover?", evidence: "Rent of £9,000 each year.", options: ["Yes", "No"], ...overrides });
}

const MISFIT_PROBABILITIES = { option_1: 0.05, option_2: 0.25, option_3: 0.7 };

describe("POST /apps/assist/api/act, task choose-option", () => {
  it("returns the list's own option of Clef's choice, its probability as the score, each option's probability, the model id, and the duration", async () => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES, { confidence: 0.6 }) }]);
    const response = await worker.fetch(post(DEV, misfitBody()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const reply = (await response.json()) as ChooseOptionReply;
    expect(reply).toEqual({
      option: "Thatch - Fibre",
      score: 0.7,
      probabilities: [
        { option: "Slate", probability: 0.05 },
        { option: "Thatch - Reed", probability: 0.25 },
        { option: "Thatch - Fibre", probability: 0.7 },
      ],
      model: CLEF,
      durationMs: expect.any(Number),
    });
    expect(ai.calls).toHaveLength(1);
  });

  it("sends Clef the value, the quote of its fact as evidence, and the question as the state, and one answer for each option, with no output cap and no reasoning setting", async () => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES) }]);
    await worker.fetch(post(DEV, misfitBody()), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(CLEF);
    expect(Object.keys(call.inputs).sort()).toEqual(["model", "questions", "state"]);
    expect(call.inputs.state).toEqual({ question: "Roof construction", value: "Long straw thatch", evidence: "Main roof | Long straw thatch" });
    const questions = call.inputs.questions as Record<string, { criteria: Record<string, unknown> }>;
    expect(Object.keys(questions.answer!.criteria)).toEqual(["option_1", "option_2", "option_3"]);
  });

  it("sends Clef one gate with its evidence, and returns Yes or No", async () => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply({ option_1: 0.9, option_2: 0.1 }) }]);
    const response = await worker.fetch(post(DEV, gateBody()), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ option: "Yes", score: 0.9 });
    expect(ai.calls[0]!.inputs.state).toEqual({ question: "Loss of rent cover?", evidence: "Rent of £9,000 each year." });
  });

  it("takes a question of null when the set has no text", async () => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES) }]);
    const response = await worker.fetch(post(DEV, misfitBody({ question: null })), env);
    expect(response.status).toBe(200);
    expect(ai.calls[0]!.inputs.state).toEqual({ question: null, value: "Long straw thatch", evidence: "Main roof | Long straw thatch" });
  });

  it("takes 255 options, Clef's limit", async () => {
    const options = Array.from({ length: CHOOSE_OPTION_MAX_OPTIONS }, (_v, index) => `Option ${index + 1}`);
    const probabilities = Object.fromEntries(options.map((_o, index) => [`option_${index + 1}`, index === 0 ? 1 : 0]));
    const { env } = makeEnv([{ reply: clefChoiceReply(probabilities) }]);
    const response = await worker.fetch(post(DEV, misfitBody({ options })), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ option: "Option 1", score: 1 });
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES) }]);
    const response = await worker.fetch(post(LOCAL, misfitBody(), { origin: VITE }), env);
    expect(response.status).toBe(200);
  });

  it.each([
    ["a choice that is not an answer id", clefChoiceReply(MISFIT_PROBABILITIES, { choice: "Thatch - Fibre" })],
    ["an option text as a key", clefChoiceReply({ ...MISFIT_PROBABILITIES, Slate: 0 })],
    ["a missing answer", { model: "clef", answers: {}, usage: { input_tokens: 10, output_tokens: 0 } }],
    ["text", choicesReply("Thatch - Fibre")],
  ])("gives 502 bad-reply for a Clef reply with %s", async (_name, reply) => {
    const { env } = makeEnv([{ reply }]);
    const response = await worker.fetch(post(DEV, misfitBody()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(504), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind, and never picks a default", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, misfitBody()), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  it("gives 502 no-binding when env.AI is absent", async () => {
    const { env } = makeEnv([], false);
    const response = await worker.fetch(post(DEV, misfitBody()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "no-binding" });
  });

  it("gives 413 too-large and calls no model when the state may not fit the Clef window", async () => {
    // Each control character is 6 bytes of JSON text, so 19,000 of them pass the text limit and not the window.
    const { env, ai } = makeEnv([]);
    const response = await worker.fetch(post(DEV, gateBody({ evidence: `a${"\u0001".repeat(19_000)}` })), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "too-large", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });

  it("gives 401 with no ss_access cookie, and calls no model", async () => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES) }]);
    const response = await worker.fetch(post(DEV, misfitBody(), { cookie: null }), env);
    expect(response.status).toBe(401);
    expect(ai.calls).toEqual([]);
  });

  it.each([
    ["an unknown kind", misfitBody({ kind: "conflict" })],
    ["a misfit with no evidence", JSON.stringify({ task: "choose-option", kind: "misfit", question: "Q", value: "v", options: OPTIONS })],
    ["a misfit with a blank evidence", misfitBody({ evidence: " " })],
    ["a misfit with an evidence above 20,000 characters", misfitBody({ evidence: "a".repeat(20_001) })],
    ["a gate with a value", gateBody({ value: "x" })],
    ["a misfit with no value", JSON.stringify({ task: "choose-option", kind: "misfit", question: "Q", evidence: "e", options: OPTIONS })],
    ["a blank value", misfitBody({ value: " " })],
    ["a blank evidence", gateBody({ evidence: "" })],
    ["no question field", JSON.stringify({ task: "choose-option", kind: "misfit", value: "v", evidence: "e", options: OPTIONS })],
    ["a question that is not text", misfitBody({ question: 7 })],
    ["one option", misfitBody({ options: ["Slate"] })],
    ["256 options", misfitBody({ options: Array.from({ length: CHOOSE_OPTION_MAX_OPTIONS + 1 }, (_v, index) => `Option ${index}`) })],
    ["a blank option", misfitBody({ options: ["Slate", " "] })],
    ["an option that is not text", misfitBody({ options: ["Slate", 2] })],
    ["the same option twice, with other case", misfitBody({ options: ["Slate", "SLATE"] })],
    ["a second value", misfitBody({ values: ["a", "b"] })],
    ["a case id", misfitBody({ caseId: 913377 })],
    ["a model", misfitBody({ model: "@cf/cloudflare/clef-flash" })],
    ["a value above 20,000 characters", misfitBody({ value: "a".repeat(20_001) })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([{ reply: clefChoiceReply(MISFIT_PROBABILITIES) }]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });
});

describe("act logging, task choose-option", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no value, evidence, question, option, or model text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = {
      value: "Unique fact value Calloway 5101",
      evidence: "Unique evidence 5102",
      question: "Unique question 5103",
      option: "Unique option 5104",
      model: "Unique model text 5105",
    };
    const misfit = misfitBody({ value: markers.value, evidence: markers.evidence, question: markers.question, options: [markers.option, "Other"] });
    const gate = gateBody({ evidence: markers.evidence, question: markers.question, options: [markers.option, "No"] });
    const steps: FakeAiStep[] = [
      { reply: clefChoiceReply({ option_1: 0.6, option_2: 0.4 }) },
      { reply: { model: markers.model, answers: { answer: { choice: markers.model } } } },
      { error: platformError(504, markers.model) },
      { error: platformError(429, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, i % 2 === 0 ? misfit : gate), env);
    await worker.fetch(post(DEV, misfitBody({ value: markers.value, extra: markers.model })), env);
    await worker.fetch(post(DEV, gateBody({ evidence: `${markers.evidence}${"\u0001".repeat(19_000)}` })), env);

    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway"]) expect(text).not.toContain(value);
      }
    }
  });
});
