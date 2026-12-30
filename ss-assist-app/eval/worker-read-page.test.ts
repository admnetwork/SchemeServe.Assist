import { describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../test/fake-ai";
import { READ_PAGE_SCHEMA, readPageMessages, readPageRequest, VISION_MODEL } from "../src/worker/prompts/read-page";
import worker, { type EvalEnv } from "./worker";

// Slice 5 Task 18c, review R2 of 2026-11-28: the eval Worker calls the vision model with the request of the read-page
// act task, through the one model adapter, so that a live run measures what the act route sends. The tests use the
// fake AI binding. Synthetic data only.

const GLM = "@cf/zai-org/glm-5.3";
const BASE = "http://localhost:8790";
const PNG = `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4))}`;
const OPTIONS = ["Monitored", "None"];
const LINES = ["Alarm [x] Monitored [ ] None"];

function makeEnv(steps: FakeAiStep[]): { env: EvalEnv; ai: FakeAi } {
  const ai = new FakeAi(steps);
  return { env: { AI: ai, AI_MODEL: GLM }, ai };
}

function post(body: unknown): Request {
  return new Request(`${BASE}/read-page`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function call(env: EvalEnv, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await worker.fetch(post(body), env);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("eval worker, POST /read-page", () => {
  it("sends the messages, the schema, the model, and the max_tokens of the act route, and returns the lines with the duration and the tokens", async () => {
    const { env, ai } = makeEnv([{ reply: withUsage(choicesReply(JSON.stringify({ lines: LINES })), 3100, 40) }]);
    const { status, body } = await call(env, { caseId: "vision-form~page-1", image: PNG, options: OPTIONS });
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: "vision-form~page-1", model: VISION_MODEL, promptTokens: 3100, completionTokens: 40, value: { lines: LINES } });
    expect(body.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof body.durationMs).toBe("number");
    const request = readPageRequest(PNG, OPTIONS);
    expect(ai.calls).toEqual([
      {
        model: VISION_MODEL,
        inputs: { messages: readPageMessages(PNG, OPTIONS), response_format: { type: "json_schema", json_schema: READ_PAGE_SCHEMA }, max_tokens: request.maxTokens, stream: true, stream_options: { include_usage: true } },
      },
    ]);
    expect(request.maxTokens).toBeGreaterThan(100_000);
  });

  it("records the error kind of a model error", async () => {
    const { env } = makeEnv([{ error: platformError(429) }]);
    const { status, body } = await call(env, { caseId: "vision-form~page-1", image: PNG, options: [] });
    expect(status).toBe(429);
    expect(body).toMatchObject({ caseId: "vision-form~page-1", model: VISION_MODEL, error: "rate-limited" });
  });

  it.each([
    ["no caseId", { image: PNG, options: [] }],
    ["a caseId that is not a page id", { caseId: "page 1", image: PNG, options: [] }],
    ["an image that is not a data URI", { caseId: "vision-form~page-1", image: "https://example.com/a.png", options: [] }],
    ["an extra field", { caseId: "vision-form~page-1", image: PNG, options: [], effort: "high" }],
    ["options that are not a list", { caseId: "vision-form~page-1", image: PNG, options: "None" }],
  ])("gives 400 for %s, and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    expect((await call(env, body)).status).toBe(400);
    expect(ai.calls).toEqual([]);
  });
});
