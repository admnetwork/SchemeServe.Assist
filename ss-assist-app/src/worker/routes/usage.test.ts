import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { fakeUsageSink, type FakeUsageSink } from "../../../test/fake-usage-sink";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { checkUsageEvent } from "../../domain/usage/event";
import worker, { type Env } from "../index";

// Slice 14 Task 12: POST /apps/assist/api/usage takes one job summary. Synthetic values only.
// The Worker gets a fake sink and a fake rate limit binding.

let sink: FakeUsageSink;
let sinkOptions: unknown[];
vi.mock("../usage/arden-sink", () => ({
  ardenSink: (_env: unknown, _access: unknown, options: unknown) => {
    sinkOptions.push(options);
    return { deliver: (event: never) => sink.deliver(event) };
  },
}));

const HOST = "acme.dev.schemeserve.com";
const DEV = `https://${HOST}`;
const LOCAL = "http://127.0.0.1:8787";
const JOB = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const NOW = Date.parse("2026-12-24T10:00:00.000Z");
const GOOD = {
  jobId: JOB,
  workflow: "ingestion",
  outcome: "confirmed",
  browserMs: 61000,
  browserEvents: 7,
  browserInputKind: "pdf",
  browserInputBytes: 245000,
  browserInputPages: 8,
  browserInputChars: 18200,
  browserInputFiles: 1,
};

// Counts each key, as the platform does, and refuses a key over the limit of the configuration.
function fakeLimiter(limit = 30) {
  const counts = new Map<string, number>();
  return {
    counts,
    limit: async ({ key }: { key: string }) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= limit };
    },
  };
}

let pair: TestKeyPair;
let token: string;
let limiter: ReturnType<typeof fakeLimiter>;
let errors: MockInstance;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
beforeEach(() => {
  sink = fakeUsageSink();
  sinkOptions = [];
  limiter = fakeLimiter();
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

type Options = { site?: string; origin?: string | null; cookie?: string | null; type?: string; method?: string; env?: Partial<Env> };

async function send(body: unknown, { site = DEV, origin = site, cookie = token, type = "application/json", method = "POST", env = {} }: Options = {}): Promise<Response> {
  const headers = new Headers({ "Content-Type": type });
  if (origin !== null) headers.set("Origin", origin);
  if (cookie !== null) headers.set("Cookie", `ss_access=${cookie}`);
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const tasks: Promise<unknown>[] = [];
  const response = await worker.fetch(
    new Request(`${site}/apps/assist/api/usage`, { method, headers, ...(method === "GET" ? {} : { body: raw }) }),
    {
      DEPLOYMENT_ENV: "dev",
      USAGE_RATE_LIMIT: limiter,
      JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
      JWT_SIGNING_KEY_B_STORE: secret("null"),
      JWT_ISSUER_STORE: secret(ISSUER),
      JWT_AUDIENCE_STORE: secret(AUDIENCE),
      ...env,
    },
    { waitUntil: (task) => void tasks.push(task) },
  );
  await Promise.all(tasks);
  return response;
}

describe("a good job summary", () => {
  it("gives exactly one job-summary event, with the identity and the times of the Worker", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const response = await send(GOOD, { cookie: await signToken(pair, validClaims({ MasterAccountId: "7", exp: NOW / 1000 + 600, nbf: NOW / 1000 - 60 })) });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(sink.events).toHaveLength(1);
    const [event] = sink.events;
    expect(checkUsageEvent(event)).toEqual({ ok: true, event });
    const time = new Date(NOW).toISOString();
    expect(event).toEqual({
      ...GOOD, v: 1, kind: "job-summary", eventId: expect.any(String), startedAt: time, endedAt: time,
      environment: "dev", siteId: 7, userId: 42, host: HOST,
    });
    // The record of a summary takes the status of this route.
    expect(sinkOptions).toEqual([{ summaryStatus: 204 }]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("needs no browser input", async () => {
    const { jobId, workflow, outcome, browserMs, browserEvents } = GOOD;
    expect((await send({ jobId, workflow, outcome, browserMs, browserEvents })).status).toBe(204);
    expect(sink.events).toHaveLength(1);
  });
});

describe("a bad body", () => {
  const without = (key: keyof typeof GOOD) => Object.fromEntries(Object.entries(GOOD).filter(([name]) => name !== key));

  it.each<[string, unknown]>([
    ...["siteId", "userId", "environment", "host", "startedAt", "endedAt", "eventId", "v", "kind", "note"].map((key): [string, unknown] => [`the extra key ${key}`, { ...GOOD, [key]: 1 }]),
    ["an own __proto__ key", `{"__proto__":{},${JSON.stringify(GOOD).slice(1)}`],
    ["no job id", without("jobId")],
    ["no outcome", without("outcome")],
    ["no count of events", without("browserEvents")],
    ["a job id that is not a GUID", { ...GOOD, jobId: "12345" }],
    ["an unknown workflow", { ...GOOD, workflow: "other" }],
    ["an unknown outcome", { ...GOOD, outcome: "done" }],
    ["an unknown kind of input", { ...GOOD, browserInputKind: "synthetic.pdf" }],
    ["a negative number", { ...GOOD, browserMs: -1 }],
    ["a fraction", { ...GOOD, browserEvents: 1.5 }],
    ["a number over the limit", { ...GOOD, browserInputBytes: 1_000_000_001 }],
    ["a number as text", { ...GOOD, browserMs: "61000" }],
    ["a null value", { ...GOOD, browserInputPages: null }],
    ["a list", [GOOD]],
    ["null", null],
    ["text that is not JSON", "{"],
    ["an empty body", ""],
    ["more than 4 KiB", `${JSON.stringify(GOOD)}${" ".repeat(4096)}`],
  ])("%s gives a 400 and no event", async (_name, body) => {
    const response = await send(body);
    expect(response.status).toBe(400);
    expect(sink.events).toEqual([]);
    // A refused body does not use the limit of the person.
    expect(limiter.counts.size).toBe(0);
  });

  it("takes a body of exactly 4 KiB", async () => {
    expect((await send(JSON.stringify(GOOD).padEnd(4096))).status).toBe(204);
  });
});

describe("the access and the origin", () => {
  it.each<[string, Options, number]>([
    ["no session", { cookie: null }, 401],
    ["no Origin", { origin: null }, 403],
    ["another SchemeServe origin", { origin: "https://other.dev.schemeserve.com" }, 403],
    ["another host", { site: "https://acme.labs.schemeserve.com" }, 404],
    ["another media type", { type: "text/plain" }, 415],
    ["GET", { method: "GET" }, 405],
  ])("%s gives no event", async (_name, options, status) => {
    expect((await send(GOOD, options)).status).toBe(status);
    expect(sink.events).toEqual([]);
  });

  it("a user with no site gets a 403 and no event, as in act", async () => {
    expect((await send(GOOD, { cookie: await signToken(pair, validClaims()) })).status).toBe(403);
    expect(sink.events).toEqual([]);
  });
});

describe("the rate limit", () => {
  it("refuses the 31st summary of a user with a 429 and no event, and keeps another user free", async () => {
    for (let index = 0; index < 30; index += 1) expect((await send(GOOD)).status).toBe(204);
    expect((await send(GOOD)).status).toBe(429);
    expect(sink.events).toHaveLength(30);
    const other = await signToken(pair, validClaims({ MasterAccountId: "7", UserId: "43", sub: "43" }));
    expect((await send(GOOD, { cookie: other })).status).toBe(204);
    expect([...limiter.counts]).toEqual([["42", 31], ["43", 1]]);
  });

  it.each<[string, Partial<Env>]>([
    ["absent", { USAGE_RATE_LIMIT: undefined }],
    ["broken", { USAGE_RATE_LIMIT: { limit: () => Promise.reject(new Error("private text")) } }],
  ])("a binding that is %s gives a 503 and no event", async (_name, env) => {
    const response = await send(GOOD, { env });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private");
    expect(sink.events).toEqual([]);
  });

  it("local dev mode checks the body, uses no limit, and delivers nothing", async () => {
    const env = { USAGE_RATE_LIMIT: undefined };
    expect((await send(GOOD, { site: LOCAL, cookie: null, env })).status).toBe(204);
    expect((await send({ ...GOOD, note: 1 }, { site: LOCAL, cookie: null, env })).status).toBe(400);
    expect(sink.events).toEqual([]);
  });
});
