import { describe, expect, it } from "vitest";
import { ONE_CHANGE_SCHEMA } from "../src/domain/change/one-change-schema";
import { FakeAi, choicesReply, platformError, toolCallsReply, withUsage, type FakeAiStep } from "../test/fake-ai";
import casesJson from "./e1/cases.json";
import type { E1Case } from "./e1/score";
import { E1_OUTPUT_NAME } from "./prompt";
import worker, { type EvalEnv } from "./worker";

const MODEL = "@cf/zai-org/glm-5.3";
const BASE = "http://localhost:8790";
const cases = casesJson as E1Case[];
const first = cases[0] as E1Case;

function makeEnv(steps: FakeAiStep[]): { env: EvalEnv; ai: FakeAi } {
  const ai = new FakeAi(steps);
  return { env: { AI: ai, AI_MODEL: MODEL }, ai };
}

function post(body: unknown, path = "/e1"): Request {
  return new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function call(env: EvalEnv, request: Request): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await worker.fetch(request, env);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("eval worker, POST /e1", () => {
  it("calls the model with the tools method and returns the structured value, the model, the hash, the duration, and the tokens", async () => {
    const reply = withUsage(toolCallsReply([{ name: E1_OUTPUT_NAME, arguments: JSON.stringify(first.expected) }]), 1200, 80);
    const { env, ai } = makeEnv([{ reply }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "tools", strict: true }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: first.id, method: "tools", strict: true, model: MODEL, promptTokens: 1200, completionTokens: 80, value: first.expected });
    expect(body.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof body.durationMs).toBe("number");
    expect(body.error).toBeUndefined();

    const inputs = ai.calls[0]?.inputs ?? {};
    expect(ai.calls[0]?.model).toBe(MODEL);
    expect(inputs.tools).toEqual([{ type: "function", function: { name: E1_OUTPUT_NAME, parameters: ONE_CHANGE_SCHEMA, strict: true } }]);
    expect(inputs.tool_choice).toBe("required");
    const messages = inputs.messages as { role: string; content: string }[];
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.content.endsWith(first.request)).toBe(true);
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
  });

  it("sends response_format with the schema, and no strict when the body has none", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(first.expected)) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "response_format" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ method: "response_format", strict: null, value: first.expected });
    expect(body).not.toHaveProperty("promptTokens");
    expect(ai.calls[0]?.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: E1_OUTPUT_NAME, schema: ONE_CHANGE_SCHEMA } });
  });

  it("sends only the messages for the json method", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(first.expected)) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ method: "json", strict: null, value: first.expected });
    expect(Object.keys(ai.calls[0]?.inputs ?? {})).toEqual(["messages"]);
  });

  it("answers 429 with the error kind for a rate-limited call", async () => {
    const { env } = makeEnv([{ error: platformError(429) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(429);
    expect(body).toMatchObject({ caseId: first.id, method: "json", strict: null, model: MODEL, error: "rate-limited" });
    expect(body).not.toHaveProperty("value");
  });

  it("answers 502 with the error kind for a reply that it cannot read, and holds no model text", async () => {
    const { env } = makeEnv([{ reply: choicesReply("not json, secret words") }]);
    const response = await worker.fetch(post({ caseId: first.id, method: "json" }), env);
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(JSON.parse(text)).toMatchObject({ error: "bad-reply" });
    expect(text).not.toContain("secret words");
  });

  it("answers 502 with no-binding when the AI binding is missing", async () => {
    const { status, body } = await call({ AI_MODEL: MODEL }, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(502);
    expect(body).toMatchObject({ error: "no-binding" });
  });

  it.each([
    ["an unknown case", { caseId: "e1-none", method: "json" }],
    ["an unknown method", { caseId: "e1-add-01", method: "xml" }],
    ["strict with json", { caseId: "e1-add-01", method: "json", strict: true }],
    ["strict that is not a boolean", { caseId: "e1-add-01", method: "tools", strict: "yes" }],
    ["an extra key", { caseId: "e1-add-01", method: "json", request: "free text" }],
    ["a body that is not an object", ["e1-add-01"]],
  ])("answers 400 for %s and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    const result = await call(env, post(body));
    expect(result.status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("answers 405 for a method other than POST, and 404 for another path", async () => {
    const { env, ai } = makeEnv([]);
    expect((await worker.fetch(new Request(`${BASE}/e1`), env)).status).toBe(405);
    expect((await worker.fetch(post({ caseId: first.id, method: "json" }, "/act"), env)).status).toBe(404);
    expect(ai.calls).toHaveLength(0);
  });
});
