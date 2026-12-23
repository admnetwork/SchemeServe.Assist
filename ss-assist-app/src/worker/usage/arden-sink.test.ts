import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { ENVIRONMENTS, type EnvironmentName } from "../../domain/environments";
import type { JobSummaryEvent, ModelCallEvent, UsageEvent } from "../../domain/usage/event";
import { toArdenRecord } from "../../domain/usage/arden-record";
import { fakeFetch, header, json, type FetchHandler } from "../../../test/fake-fetch";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, type TestKeyPair } from "../../../test/jwt";
import type { AccessAllowed } from "../access";
import { ardenSink, type ArdenSinkEnv } from "./arden-sink";

// Synthetic values only.
const EVENT_ID = "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11";
const JOB_ID = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const JWT = /eyJ[A-Za-z0-9_-]*\./;

const base = {
  v: 1,
  eventId: EVENT_ID,
  startedAt: "2026-12-04T10:14:21.070Z",
  endedAt: "2026-12-04T10:15:02.120Z",
  environment: "dev",
  siteId: 7,
  userId: 42,
  host: "example.dev.schemeserve.com",
  jobId: JOB_ID,
  workflow: "ingestion",
} as const;

const EVENT: ModelCallEvent = {
  ...base,
  kind: "model-call",
  route: "act",
  task: "map-submission",
  status: 200,
  model: "@cf/zai-org/glm-5.3",
  outcome: "ok",
  durationMs: 41050,
  wallMs: 41200,
  requestBytes: 61250,
  responseBytes: 9100,
  promptBytes: 58900,
  rates: "2026-12-04",
};
const SUMMARY: JobSummaryEvent = { ...base, kind: "job-summary", outcome: "confirmed", browserMs: 1000, browserEvents: 2 };

const ACCESS: AccessAllowed = { ok: true, userId: 42, accountId: 7, accessGroup: "Administrators", environment: "dev" };

let pair: TestKeyPair;
let error: MockInstance;
let others: MockInstance[];

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
});
beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  others = (["log", "info", "warn", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(() => {
  for (const spy of others) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function env(overrides: Partial<ArdenSinkEnv> = {}): ArdenSinkEnv {
  return {
    DEPLOYMENT_ENV: "dev",
    ARDEN_LOG_DISABLED: "false",
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "private")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
    ...overrides,
  };
}

const accept: FetchHandler = () => json(200, true);
const line = (code: string, messageId: string | null = EVENT_ID, correlationId: string | null = JOB_ID) =>
  JSON.stringify({ service: "ss-assist", code, messageId, correlationId });
const written = (): unknown[] => error.mock.calls.map((call) => (expect(call).toHaveLength(1), call[0]));

describe("ardenSink delivery", () => {
  it.each(Object.keys(ENVIRONMENTS) as EnvironmentName[])("posts the record once to the sink of %s", async (name) => {
    const fake = fakeFetch(accept);
    const event = { ...EVENT, environment: name };
    await ardenSink(env({ DEPLOYMENT_ENV: name }), { ...ACCESS, environment: name }, { fetch: fake.fetch }).deliver(event);
    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0]!;
    expect(url).toBe(`${ENVIRONMENTS[name].base}/logs/sink`);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(JSON.parse(init.body as string)).toEqual(toArdenRecord(event, { newGuid: () => "" }));
    expect(written()).toEqual([]);
  });

  it("sends exactly three headers, with the System token of the verified user and site", async () => {
    const fake = fakeFetch(accept);
    await ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(EVENT);
    const { init } = fake.calls[0]!;
    expect([...new Headers(init.headers).keys()].sort()).toEqual(["accept", "authorization", "content-type"]);
    const token = /^Bearer (.+)$/.exec(header(init, "authorization")!)![1]!;
    const claims = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
    expect(claims).toMatchObject({ UserId: "42", MasterAccountId: "7", AccessGroup: "System" });
  });

  it("signs a new token for each delivery", async () => {
    const reads = vi.fn(async () => bundle(pair, "private"));
    const fake = fakeFetch(accept);
    const sink = ardenSink(env({ JWT_SIGNING_KEY_A_STORE: { get: reads } }), ACCESS, { fetch: fake.fetch });
    await sink.deliver(EVENT);
    await sink.deliver(EVENT);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(fake.calls).toHaveLength(2);
  });

  it("gives an event with no job a new correlation id", async () => {
    const { jobId: _, ...event } = EVENT;
    const fake = fakeFetch(accept);
    await ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(event);
    expect((JSON.parse(fake.calls[0]!.init.body as string) as { correlationId: string }).correlationId).toMatch(GUID);
  });

  it("sends a job summary with the status of the usage route", async () => {
    const fake = fakeFetch(accept);
    await ardenSink(env(), ACCESS, { fetch: fake.fetch, summaryStatus: 204 }).deliver(SUMMARY);
    expect(JSON.parse(fake.calls[0]!.init.body as string)).toMatchObject({ responseStatusCode: 204 });
  });

  it("uses the global fetch by default", async () => {
    const global = vi.fn(async () => json(200, true));
    vi.stubGlobal("fetch", global);
    await ardenSink(env(), ACCESS).deliver(EVENT);
    expect(global).toHaveBeenCalledTimes(1);
  });
});

describe("ardenSink failures", () => {
  const replies: [string, FetchHandler][] = [
    ["a 403", () => json(403, true)],
    ["a 500", () => new Response("private text", { status: 500 })],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://other.test/logs/sink" } })],
    ["false", () => json(200, false)],
    ["the text \"true\" in quotes", () => json(200, "true")],
    ["an empty reply", () => new Response(null, { status: 200 })],
    ["a long reply", () => new Response(`true${" ".repeat(100)}`)],
    ["a thrown fetch", () => { throw new Error("private text"); }],
  ];
  it.each(replies)("writes one line for %s and does not try again", async (_name, handler) => {
    const fake = fakeFetch(handler);
    await expect(ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(EVENT)).resolves.toBeUndefined();
    expect(fake.calls).toHaveLength(1);
    expect(written()).toEqual([line("arden_delivery_failed")]);
  });

  it("stops after 3 s", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fake = fakeFetch((_url, init) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new Error("private text")));
      controller.abort();
    }));
    await ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(EVENT);
    expect(timeout).toHaveBeenCalledWith(3000);
    expect(fake.calls).toHaveLength(1);
    expect(written()).toEqual([line("arden_delivery_failed")]);
  });

  it("writes the correlation id of the record when the event has no job", async () => {
    const { jobId: _, ...event } = EVENT;
    const fake = fakeFetch(() => json(500, false));
    await ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(event);
    const sent = JSON.parse(fake.calls[0]!.init.body as string) as { correlationId: string };
    expect(written()).toEqual([line("arden_delivery_failed", EVENT_ID, sent.correlationId)]);
  });
});

describe("ardenSink with no call", () => {
  const cases: [string, () => ArdenSinkEnv, AccessAllowed | "local", unknown, string[]][] = [
    ["the off-switch", () => env({ ARDEN_LOG_DISABLED: "true" }), ACCESS, EVENT, []],
    ["local dev mode", () => env(), "local", EVENT, []],
    ["an unknown environment", () => env({ DEPLOYMENT_ENV: "test" }), { ...ACCESS, environment: "test" }, EVENT, [line("arden_delivery_failed")]],
    ["no signing key", () => env({ JWT_SIGNING_KEY_A_STORE: secret("null") }), ACCESS, EVENT, [line("arden_delivery_failed")]],
    ["a user with no site", () => env(), { ...ACCESS, accountId: null }, { ...EVENT, siteId: 0 }, [line("usage_no_site")]],
    ["an event with an extra field", () => env(), ACCESS, { ...EVENT, note: "private text" }, [line("usage_event_invalid")]],
    ["an event of another site", () => env(), ACCESS, { ...EVENT, siteId: 8 }, [line("usage_event_invalid")]],
    ["an event of another user", () => env(), ACCESS, { ...EVENT, userId: 43 }, [line("usage_event_invalid")]],
    ["an event of another environment", () => env(), ACCESS, { ...EVENT, environment: "live" }, [line("usage_event_invalid")]],
    ["a summary with no status", () => env(), ACCESS, SUMMARY, [line("usage_event_invalid")]],
    ["ids that are not GUIDs", () => env(), ACCESS, { ...EVENT, eventId: "private text", jobId: "private text" }, [line("usage_event_invalid", null, null)]],
    ["an event that is null", () => env(), ACCESS, null, [line("usage_event_invalid", null, null)]],
  ];
  it.each(cases)("%s", async (_name, makeEnv, access, event, expected) => {
    const fake = fakeFetch(accept);
    await expect(ardenSink(makeEnv(), access, { fetch: fake.fetch }).deliver(event as UsageEvent)).resolves.toBeUndefined();
    expect(fake.calls).toEqual([]);
    expect(written()).toEqual(expected);
  });

  it("writes the no-site line once for a request with two events", async () => {
    const sink = ardenSink(env(), { ...ACCESS, accountId: null }, { fetch: fakeFetch(accept).fetch });
    await sink.deliver(EVENT);
    await sink.deliver(EVENT);
    expect(written()).toEqual([line("usage_no_site")]);
  });
});

describe("the credential test", () => {
  it.each([["accepted", accept], ["refused", () => json(403, false)]] as [string, FetchHandler][])(
    "keeps the token in the Authorization header only when the record is %s",
    async (_name, handler) => {
      const fake = fakeFetch(handler);
      await ardenSink(env(), ACCESS, { fetch: fake.fetch }).deliver(EVENT);
      const { url, init } = fake.calls[0]!;
      const rest = new Headers(init.headers);
      expect(rest.get("authorization")).toMatch(JWT);
      rest.delete("authorization");
      expect(rest.has("cookie")).toBe(false);
      for (const text of [url, init.body as string, JSON.stringify([...rest]), ...written()]) expect(text).not.toMatch(JWT);
    },
  );
});
