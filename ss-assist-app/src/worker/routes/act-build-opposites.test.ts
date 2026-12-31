import { beforeAll, describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { OPPOSITE_REPLY_SCHEMA } from "../../domain/build/rules/opposite-reply";
import worker, { type Env } from "../index";
import { BUILD_OPPOSITES_OUTPUT_NAME, buildOppositesMessages } from "../prompts/build-opposites";
import type { BuildOppositesReply } from "./act";

// The build-opposites task of the act route (slice 18). The browser sends the words of the rules and the text of the specification. The route
// calls GLM 5.3 once and checks the shape of the reply. The browser checks each quote. The route stores nothing. All values are synthetic.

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

const INPUT = {
  rules: [{ id: "rule-1", action: "decline" as const, sections: ["2. Limits"], quotes: ["Decline a dog that bites"] }],
  sections: [{ id: "section-1", title: "2. Limits", text: "- Decline a dog that bites\n- A dog that bites is welcome\n" }],
};
const body = (overrides: object = {}) => JSON.stringify({ task: "build-opposites", ...INPUT, ...overrides });
const REPLY = { rules: [{ id: "rule-1", against: [{ kind: "opposite", quote: "A dog that bites is welcome" }] }] };
const step = (value: unknown): FakeAiStep => ({ reply: choicesReply(JSON.stringify(value)) });

async function run(env: Env, raw = body(), options: { origin?: string; token?: string } = {}): Promise<{ status: number; result: BuildOppositesReply }> {
  const response = await worker.fetch(post(DEV, raw, options), env);
  return { status: response.status, result: (await response.json()) as BuildOppositesReply };
}

describe("POST /apps/assist/api/act, task build-opposites", () => {
  it("makes one strict call with no effort and no token cap, and gives the reply", async () => {
    const { env, ai } = makeEnv([step(REPLY)]);
    const { status, result } = await run(env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: REPLY, model: MODEL, issues: [] });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs.messages).toEqual(buildOppositesMessages(INPUT));
    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: BUILD_OPPOSITES_OUTPUT_NAME, strict: true, schema: OPPOSITE_REPLY_SCHEMA } });
    expect(ai.calls[0]!.inputs.stream).toBe(true);
    expect(Object.keys(ai.calls[0]!.inputs).join()).not.toMatch(/max|effort/);
  });

  it("leaves out an entry of another form, so that the browser asks for the rule again", async () => {
    const { result } = await run(makeEnv([step({ rules: [...REPLY.rules, { id: "rule-2", against: [{ kind: "maybe", quote: "A" }] }, { id: 3, against: [] }] })]).env);
    expect(result).toMatchObject({ reply: REPLY, issues: [] });
  });

  it("gives an issue and no reply for a reply of another shape", async () => {
    const { status, result } = await run(makeEnv([step({ results: [] })]).env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: null, issues: [{ id: "act:unreadable-build-opposites", blocking: true }] });
  });

  it.each<[string, object]>([
    ["an effort", { effort: "low" }],
    ["no rule", { rules: [] }],
    ["the same rule two times", { rules: [INPUT.rules[0], INPUT.rules[0]] }],
    ["an id that code did not make", { rules: [{ ...INPUT.rules[0], id: "R1" }] }],
    ["another action", { rules: [{ ...INPUT.rules[0], action: "warning" }] }],
    ["a rule with no words", { rules: [{ ...INPUT.rules[0], quotes: [] }] }],
    ["a rule with another key", { rules: [{ ...INPUT.rules[0], reason: "Bites" }] }],
    ["no section", { sections: [] }],
    ["a section with no text", { sections: [{ ...INPUT.sections[0], text: " " }] }],
  ])("refuses a body with %s, before a call", async (_name, overrides) => {
    const { env, ai } = makeEnv([]);
    expect((await run(env, body(overrides))).status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("refuses a request with no session, and gives the failure of the platform", async () => {
    const { env, ai } = makeEnv([]);
    expect((await run(env, body(), { token: "bad" })).status).toBe(401);
    expect(ai.calls).toEqual([]);
    expect((await run(makeEnv([{ error: platformError(429) }]).env)).status).toBe(429);
  });
});
