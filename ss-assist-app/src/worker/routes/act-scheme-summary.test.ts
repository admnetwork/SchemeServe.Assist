import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import worker, { type Env } from "../index";

// The scheme-summary task of the act route (slice 13 Task 33). All values are made up.

const DEV = "https://acme.dev.schemeserve.com";
let pair: TestKeyPair;
let token: string;
beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
afterEach(() => vi.restoreAllMocks());

const BODY = { task: "scheme-summary", items: [{ id: "F1", kind: "scheme", text: "Scheme: Testley shops" }] };
// The route gives an id that does not exist to the browser, which refuses the sentence and counts it.
const SUMMARY = { groups: [{ subject: "Claims", ids: ["F9"] }], sentences: [{ part: "covers", text: "The product covers Testley shops.", ids: ["F1"] }, { part: "covers", text: "It covers more.", ids: ["F9"] }] };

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

describe("POST /apps/assist/api/act, task scheme-summary", () => {
  it("calls the model once, as a stream, with no effort and no cap, and gives the sentences and the groups", async () => {
    const { ai, status, body } = await post([reply(SUMMARY)]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ summary: SUMMARY, issues: [] });
    expect(ai.calls).toHaveLength(1);
    const { inputs } = ai.calls[0]!;
    expect(inputs.stream).toBe(true);
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
  });

  it("gives empty lists as an answer", async () => {
    expect((await post([reply({ sentences: [], groups: [] })])).body).toMatchObject({ summary: { sentences: [], groups: [] }, issues: [] });
  });

  it.each([[{}], [{ sentences: [] }], [{ sentences: [{ part: "refers", text: "Shops.", ids: [] }], groups: [] }], [{ sentences: [], groups: [{ subject: "Roof", ids: [] }] }]])("gives a blocking issue for a reply that it cannot read: %j", async (value) => {
    const { status, body } = await post([reply(value)]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ summary: null, issues: [{ id: "act:unreadable-summary", blocking: true }] });
  });

  it("refuses a unit that leaves no room for the reply, and cuts nothing", async () => {
    const { ai, status } = await post([], { ...BODY, items: [{ id: "F1", kind: "endorsement", text: "word ".repeat(500_000) }] });
    expect([status, ai.calls.length]).toEqual([413, 0]);
  });

  it("makes no call for a body that is not valid, and logs no value of a body or a reply", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const logs = ["log", "warn", "error", "info"].map((name) => vi.spyOn(console, name as "log").mockImplementation(() => undefined));
    const bad = await post([], { ...BODY, author: "Testley" });
    expect([bad.status, bad.ai.calls.length]).toEqual([400, 0]);
    const failed = await post([{ error: platformError(500, "Testley") }]);
    expect(failed.status).toBe(502);
    await post([reply(SUMMARY)]);
    expect(JSON.stringify([bad.body, failed.body, logs.map((log) => log.mock.calls)])).not.toContain("Testley");
  });
});
