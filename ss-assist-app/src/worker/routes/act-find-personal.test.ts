import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import worker, { type Env } from "../index";

// The find-personal task of the act route (slice 13 Task 42). All values are made up.

const DEV = "https://acme.dev.schemeserve.com";
let pair: TestKeyPair;
let token: string;
beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
afterEach(() => vi.restoreAllMocks());

const BODY = { task: "find-personal", text: "Jane Testley runs the shop." };
const ITEMS = [{ kind: "Person", quote: "Jane Testley" }];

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

describe("POST /apps/assist/api/act, task find-personal", () => {
  it("calls the model once, with no cap, and gives the items", async () => {
    const { ai, status, body } = await post([reply({ items: ITEMS })]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ items: ITEMS, issues: [] });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs).not.toHaveProperty("max_tokens");
    expect(ai.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });

  it("gives an empty list as an answer", async () => {
    expect((await post([reply({ items: [] })])).body).toMatchObject({ items: [], issues: [] });
  });

  it.each([[{}], [{ items: [{ kind: "Animal", quote: "Rex" }] }], [{ items: [{ kind: "Person", quote: "" }] }]])("gives a blocking issue for a reply that it cannot read: %j", async (value) => {
    const { status, body } = await post([reply(value)]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ items: null, issues: [{ id: "act:unreadable-personal", blocking: true }] });
  });

  it.each([[platformError(408, "3007: Request timeout")], [platformError(504)], [new DOMException("late", "TimeoutError")]])("gives unavailable when the call hits the time limit", async (error) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { status, body } = await post([{ error }]);
    expect(status).toBeGreaterThanOrEqual(500);
    expect(body.error).toBe("unavailable");
  });

  it("makes no call for a body that is not valid, and logs no value of a body or a reply", async () => {
    const logs = ["log", "warn", "error", "info"].map((name) => vi.spyOn(console, name as "log").mockImplementation(() => undefined));
    const bad = await post([], { ...BODY, fileName: "Testley.pdf" });
    expect([bad.status, bad.ai.calls.length]).toEqual([400, 0]);
    const failed = await post([{ error: platformError(500, "Testley") }]);
    expect(failed.status).toBe(502);
    await post([reply({ items: ITEMS })]);
    expect(JSON.stringify([bad.body, failed.body, logs.map((log) => log.mock.calls)])).not.toContain("Testley");
  });
});
