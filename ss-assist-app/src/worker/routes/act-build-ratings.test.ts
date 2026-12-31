import { beforeAll, describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { givenCell, givenItem } from "../../../test/rating-read";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { ratingsReplySchema } from "../../domain/build/ratings/reply";
import worker, { type Env } from "../index";
import { BUILD_RATINGS_OUTPUT_NAME, buildRatingsMessages } from "../prompts/build-ratings";
import type { BuildRatingsReply } from "./act";

// The build-ratings task of the act route (slice 12 Task 19). The browser sends a group of units of the specification and the questions of
// the built set. The route calls GLM 5.3 once and checks the shape of the reply. The browser checks each item. The route stores nothing. All
// values are synthetic.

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

const ID = "unit-0000000a";
const INPUT = {
  units: [{ id: ID, sectionTitle: "1. Fees", above: [], before: "", header: [], text: "The fee is £50." }],
  pages: [{ id: "PageKennel", title: "Kennel", questions: [{ name: "BitesYN", text: "Does the dog bite?", type: "YesNo" }] }],
  shownWhen: [],
};
const body = (overrides: object = {}) => JSON.stringify({ task: "build-ratings", ...INPUT, ...overrides });
const FEE = givenItem("Fee", "fee", [givenCell(ID, "Fee", "50")]);
const REPLY = { covers: [], items: [FEE], noRate: [] };
const step = (value: unknown): FakeAiStep => ({ reply: choicesReply(typeof value === "string" ? value : JSON.stringify(value)) });

async function run(env: Env, raw = body(), options: { origin?: string; token?: string } = {}): Promise<{ status: number; result: BuildRatingsReply }> {
  const response = await worker.fetch(post(DEV, raw, options), env);
  return { status: response.status, result: (await response.json()) as BuildRatingsReply };
}

describe("POST /apps/assist/api/act, task build-ratings", () => {
  it("makes one strict call with no effort and no token cap, and gives the reply", async () => {
    const { env, ai } = makeEnv([step(REPLY)]);
    const { status, result } = await run(env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: REPLY, model: MODEL, issues: [] });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs.messages).toEqual(buildRatingsMessages(INPUT));
    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: BUILD_RATINGS_OUTPUT_NAME, strict: true, schema: ratingsReplySchema([ID]) } });
    expect(ai.calls[0]!.inputs.stream).toBe(true);
    expect(Object.keys(ai.calls[0]!.inputs).join()).not.toMatch(/max|effort/);
  });

  it("keeps the other items when one has a wrong form", async () => {
    const { result } = await run(makeEnv([step({ ...REPLY, items: [FEE, { ...FEE, basis: "SetFee" }] })]).env);
    expect(result).toMatchObject({ reply: { ...REPLY, items: [FEE, null] }, issues: [] });
  });

  it("gives an issue and no reply for a reply of another shape", async () => {
    const { status, result } = await run(makeEnv([step({ results: [] })]).env);
    expect(status).toBe(200);
    expect(result).toMatchObject({ reply: null, issues: [{ id: "act:unreadable-build-ratings", blocking: true }] });
  });

  it("refuses a wrong body, and a request with no session, before a call", async () => {
    const { env, ai } = makeEnv([]);
    expect((await run(env, body({ set: {} }))).status).toBe(400);
    expect((await run(env, body({ effort: "low" }))).status).toBe(400);
    expect((await run(env, body(), { token: "bad" })).status).toBe(401);
    expect(ai.calls).toEqual([]);
  });

  it("gives the failure of the platform", async () => {
    expect((await run(makeEnv([{ error: platformError(429) }]).env)).status).toBe(429);
  });
});
