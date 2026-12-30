import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import worker, { type Env } from "../index";

// The match-options task of the act route (slice 13 Task 49). All values are made up.

const DEV = "https://acme.dev.schemeserve.com";
let pair: TestKeyPair;
let token: string;
beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
afterEach(() => vi.restoreAllMocks());

const BODY = { task: "match-options", values: [{ id: "value-1", question: "What is the trade?", value: "tea shop" }], options: ["ZQMARK Tea Room", "Bakery"] };
const MATCHES = [{ id: "value-1", option: "ZQMARK Tea Room", reason: "Both sell tea." }];

async function post(steps: FakeAiStep[], body: unknown = BODY) {
  const ai = new FakeAi(steps);
  const env: Env = {
    DEPLOYMENT_ENV: "dev", AI_MODEL: "@cf/zai-org/glm-5.3", AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")), JWT_SIGNING_KEY_B_STORE: secret("null"), JWT_ISSUER_STORE: secret(ISSUER), JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  const response = await worker.fetch(new Request(`${DEV}/apps/assist/api/act`, { method: "POST", headers: { "Content-Type": "application/json", Origin: DEV, Cookie: `ss_access=${token}` }, body: JSON.stringify(body) }), env);
  return { ai, status: response.status, body: (await response.json()) as Record<string, unknown> };
}
const reply = (value: unknown): FakeAiStep => ({ reply: choicesReply(JSON.stringify(value)) });

describe("POST /apps/assist/api/act, task match-options", () => {
  it("makes one streamed call with no cap, and gives the matches", async () => {
    const { ai, status, body } = await post([reply({ matches: MATCHES })]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ matches: MATCHES, issues: [] });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs).toMatchObject({ stream: true });
    expect(ai.calls[0]!.inputs).not.toHaveProperty("max_tokens");
    expect(ai.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });

  it.each([[{}], [{ matches: [] }], [{ matches: [{ ...MATCHES[0], id: "value-2" }] }]])("gives a blocking issue for a reply that it cannot read: %j", async (value) => {
    const { status, body } = await post([reply(value)]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ matches: null, issues: [{ id: "act:unreadable-matches", blocking: true }] });
  });

  it("refuses a list that leaves no room for the reply, and cuts nothing", async () => {
    const { ai, status, body } = await post([], { ...BODY, options: Array.from({ length: 30_000 }, (_, n) => `${n} ${"x".repeat(90)}`) });
    expect([status, body.error, ai.calls.length]).toEqual([413, "too_large_for_model", 0]);
  });

  it("makes no call for a body that is not valid, and logs no value of a body or a reply", async () => {
    const logs = (["log", "warn", "error", "info", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const bad = await post([], { ...BODY, scheme: "ZQMARK" });
    expect([bad.status, bad.ai.calls.length]).toEqual([400, 0]);
    const failed = await post([{ error: platformError(500, "ZQMARK") }]);
    expect(failed.status).toBe(502);
    await post([reply({ matches: MATCHES })]);
    expect(JSON.stringify([bad.body, failed.body, logs.map((log) => log.mock.calls)])).not.toContain("ZQMARK");
  });
});
