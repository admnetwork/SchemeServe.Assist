import { beforeAll, describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { LISTED_SCHEMA } from "../../domain/build/spec-checklist-text";
import worker, { type Env } from "../index";
import { BUILD_CHECKLIST_OUTPUT_NAME, buildChecklistMessages } from "../prompts/build-checklist";
import type { BuildChecklistReply } from "./act";

// The build-checklist task of the act route (slice 11 Task 35, Part B). The browser sends the text of one section. The route
// calls GLM 5.3 once and checks the shape of the reply. The browser checks each question. All values are synthetic.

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

const INPUT = { section: { title: "Dogs", text: "Each dog needs a breed.\n" }, known: [] };
const body = (overrides: object = {}) => JSON.stringify({ task: "build-checklist", ...INPUT, ...overrides });
const REPLY = { questions: [{ quote: "Each dog needs a breed", text: "Breed", type: "text", options: [], optionsQuote: "", required: "required", requiredQuote: "Each dog needs a breed", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "Each dog" }] };
const step = (value: unknown): FakeAiStep => ({ reply: choicesReply(typeof value === "string" ? value : JSON.stringify(value)) });

async function run(env: Env, raw = body(), options: { origin?: string; token?: string } = {}): Promise<{ status: number; result: BuildChecklistReply }> {
  const response = await worker.fetch(post(DEV, raw, options), env);
  return { status: response.status, result: (await response.json()) as BuildChecklistReply };
}

describe("POST /apps/assist/api/act, task build-checklist", () => {
  it("makes one strict call at the effort high, with no token cap, and gives the reply", async () => {
    const { env, ai } = makeEnv([step(REPLY)]);
    const { status, result } = await run(env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ questions: REPLY.questions, model: MODEL, issues: [] });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs.messages).toEqual(buildChecklistMessages(INPUT));
    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: BUILD_CHECKLIST_OUTPUT_NAME, strict: true, schema: LISTED_SCHEMA } });
    expect(ai.calls[0]!.inputs.reasoning_effort).toBe("high");
    expect(Object.keys(ai.calls[0]!.inputs).join()).not.toMatch(/max/);
  });

  it.each([["a reply of another shape", { sections: [] }], ["a question with one key", { questions: [{ quote: "Each dog" }] }]])("gives an issue and no reply for %s", async (_name, value) => {
    const { status, result } = await run(makeEnv([step(value)]).env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ questions: null, issues: [{ id: "act:unreadable-build-checklist", blocking: true }] });
  });

  it("refuses a wrong body, and a request with no session, before a call", async () => {
    const { env, ai } = makeEnv([]);
    expect((await run(env, body({ set: {} }))).status).toBe(400);
    expect((await run(env, body(), { token: "bad" })).status).toBe(401);
    expect(ai.calls).toEqual([]);
  });

  it("gives the failure of the platform", async () => {
    expect((await run(makeEnv([{ error: platformError(429) }]).env)).status).toBe(429);
  });
});
