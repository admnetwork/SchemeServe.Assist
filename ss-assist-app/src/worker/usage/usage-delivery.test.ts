import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { choicesReply, FakeAi } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import worker, { type Env } from "../index";

// Slice 14 Task 9: a model call through the Worker, with the real sink and a fake global fetch. Synthetic values only.

let pair: TestKeyPair;
let token: string;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function caseRequest(disabled: string) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("true")));
  const env: Env = {
    DEPLOYMENT_ENV: "dev",
    ARDEN_LOG_DISABLED: disabled,
    AI_MODEL: "@cf/zai-org/glm-5.3",
    AI: new FakeAi([{ reply: choicesReply("{}") }]),
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "private")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  const site = "https://acme.dev.schemeserve.com";
  const request = new Request(`${site}/apps/assist/api/act`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: site, Cookie: `ss_access=${token}` },
    body: JSON.stringify({ task: "case-request", request: "A private message", context: { today: "2026-11-26", schemeId: 9901, caseId: null } }),
  });
  const tasks: Promise<unknown>[] = [];
  const response = await worker.fetch(request, env, { waitUntil: (task) => void tasks.push(task) });
  await Promise.all(tasks);
  return { response, calls };
}

it("posts one record of ids, counts, and names to the sink of dev", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { response, calls } = await caseRequest("false");
  expect(response.status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://api.dev.schemeserve.com/logs/sink");
  const body = calls[0]!.init.body as string;
  expect(JSON.parse(body)).toMatchObject({ messageId: response.headers.get("X-Assist-Usage-Event"), siteId: 7, userId: 42, requestPath: "/apps/assist/usage/case" });
  for (const secretText of ["private message", "9901", token]) expect(body).not.toContain(secretText);
  expect(JSON.stringify([...new Headers(calls[0]!.init.headers)])).not.toContain(token);
  expect(error).not.toHaveBeenCalled();
});

it("posts nothing with the off-switch", async () => {
  const { response, calls } = await caseRequest("true");
  expect(response.status).toBe(200);
  expect(calls).toEqual([]);
});
