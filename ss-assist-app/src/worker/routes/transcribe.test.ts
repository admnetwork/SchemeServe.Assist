import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { FakeAi, platformError } from "../../../test/fake-ai";
import { fakeLimiter } from "../../../test/fake-limiter";
import { fakeUsageSink, type FakeUsageSink } from "../../../test/fake-usage-sink";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { recording, whisperReply } from "../../../test/recordings";
import { checkUsageEvent, type ModelCallEvent } from "../../domain/usage/event";
import { MAX_AUDIO_BYTES } from "../../domain/voice/transcribe";
import worker, { type Env } from "../index";
import { WHISPER, type AiBinding } from "../model";
import { transcribePrompt } from "../prompts/transcribe";
import type { UsageSink } from "../usage/sink";
import { MAX_TRANSCRIBE_BODY_BYTES } from "./transcribe";

// Synthetic values only. The Worker gets a fake AI and a fake sink.

let sink: UsageSink;
vi.mock("../usage/arden-sink", () => ({ ardenSink: () => ({ deliver: (event: never) => sink.deliver(event) }) }));

const DEV = "https://acme.dev.schemeserve.com";
const LOCAL = "http://127.0.0.1:8787";
const JOB = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const AUDIO = recording("webm");
const SPOKEN = "A private sentence.";
const NAME = "Private question name";

let pair: TestKeyPair;
let token: string;
let events: FakeUsageSink["events"];
let consoles: MockInstance[];
let limiter: ReturnType<typeof fakeLimiter>;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
beforeEach(() => {
  const fake = fakeUsageSink();
  sink = fake;
  events = fake.events;
  limiter = fakeLimiter();
  consoles = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
});
afterEach(() => vi.restoreAllMocks());

const logged = () => consoles.flatMap((spy) => spy.mock.calls.map((call) => call.join(" ")));

const bodyOf = (over: Record<string, unknown> = {}) => ({ audio: AUDIO, type: "audio/webm;codecs=opus", language: "en", names: [NAME], ...over });

type Options = { site?: string; body?: unknown; raw?: string; cookie?: string | null; origin?: string | null; type?: string; method?: string; signal?: AbortSignal; length?: string; env?: Partial<Env> };

async function send(ai: AiBinding | undefined, options: Options = {}) {
  const site = options.site ?? DEV;
  const headers = new Headers({ "Content-Type": options.type ?? "application/json", "X-Assist-Job": `job=${JOB}` });
  const origin = options.origin === undefined ? site : options.origin;
  if (origin !== null) headers.set("Origin", origin);
  const cookie = options.cookie === undefined ? token : options.cookie;
  if (cookie !== null) headers.set("Cookie", `ss_access=${cookie}`);
  if (options.length !== undefined) headers.set("Content-Length", options.length);
  const env: Env = {
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: "@cf/zai-org/glm-5.3",
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
    CHAT_ENABLED: "true",
    TRANSCRIBE_RATE_LIMIT: limiter,
    ...options.env,
  };
  const method = options.method ?? "POST";
  const request = new Request(`${site}/apps/assist/api/transcribe`, {
    method,
    headers,
    signal: options.signal,
    ...(method === "GET" ? {} : { body: options.raw ?? JSON.stringify(options.body ?? bodyOf()) }),
  });
  const tasks: Promise<unknown>[] = [];
  const response = await worker.fetch(request, env, { waitUntil: (task) => void tasks.push(task) });
  for (let index = 0; index < tasks.length; index++) await tasks[index];
  return { response, text: await response.text(), request };
}

// No audio, no spoken text, and no name of the page is in a log, an event, or an error.
function expectNothingPrivate(...texts: string[]) {
  const all = [...logged(), JSON.stringify(events), ...texts].join("\n");
  for (const secretText of [AUDIO, AUDIO.slice(0, 20), SPOKEN, NAME, "Synthetic"]) expect(all).not.toContain(secretText);
}

describe("POST /apps/assist/api/transcribe", () => {
  it("gives the text and the lengths, and sends the prompt of the Worker", async () => {
    const ai = new FakeAi([{ reply: whisperReply(SPOKEN, 60, 41.5) }]);
    const { response, text } = await send(ai);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.parse(text)).toEqual({ text: SPOKEN, audioMs: 60000, speechMs: 41500, unsure: false, overlapWords: null });
    expect(ai.calls).toEqual([{ model: WHISPER, inputs: { audio: AUDIO, language: "en", initial_prompt: transcribePrompt([NAME]), vad_filter: true, condition_on_previous_text: false } }]);
    expectNothingPrivate();
  });

  it("gives an empty text for a recording with no speech", async () => {
    const { response, text } = await send(new FakeAi([{ reply: whisperReply("", 5, 0) }]));
    expect([response.status, JSON.parse(text)]).toEqual([200, { text: "", audioMs: 5000, speechMs: 0, unsure: false, overlapWords: null }]);
  });

  it("gives null for a length that the model did not give", async () => {
    const { text } = await send(new FakeAi([{ reply: { text: SPOKEN } }]));
    expect(JSON.parse(text)).toEqual({ text: SPOKEN, audioMs: null, speechMs: null, unsure: false, overlapWords: null });
  });

  it("works in local dev mode, with no usage event", async () => {
    const { response } = await send(new FakeAi([{ reply: whisperReply(SPOKEN) }]), { site: LOCAL, cookie: null });
    expect(response.status).toBe(200);
    expect(response.headers.has("X-Assist-Usage-Event")).toBe(false);
    expect(events).toEqual([]);
  });
});

describe("the checks of the transcribe route", () => {
  it.each<[string, Options, number, string]>([
    ["a GET", { method: "GET" }, 405, "method_not_allowed"],
    ["no cookie", { cookie: null }, 401, "unauthenticated"],
    ["no Origin", { origin: null }, 403, "forbidden_origin"],
    ["another SchemeServe origin", { origin: "https://other.dev.schemeserve.com" }, 403, "forbidden_origin"],
    ["a raw recording", { type: "audio/webm" }, 415, "unsupported_media_type"],
    ["a body that is not JSON", { raw: `{"audio":"${AUDIO}` }, 400, "bad_request"],
    ["an unknown key", { body: bodyOf({ prompt: NAME }) }, 400, "bad_request"],
    ["another audio type", { body: bodyOf({ type: "audio/wav" }) }, 415, "unsupported_type"],
    ["bytes that do not match the type", { body: bodyOf({ audio: recording("mp4") }) }, 415, "unsupported_type"],
    ["a recording over the limit", { body: bodyOf({ audio: recording("webm", MAX_AUDIO_BYTES + 1) }) }, 413, "too_large"],
    ["a large Content-Length", { length: String(MAX_TRANSCRIBE_BODY_BYTES + 1) }, 413, "too_large"],
    ["a body over the limit", { raw: " ".repeat(MAX_TRANSCRIBE_BODY_BYTES + 1) }, 413, "too_large"],
  ])("refuses %s, with no model call", async (_, options, status, error) => {
    const ai = new FakeAi([]);
    const { response, text } = await send(ai, options);
    expect(response.status).toBe(status);
    expect(JSON.parse(text)).toMatchObject({ error });
    expect(ai.calls).toEqual([]);
    expect(events).toEqual([]);
    expectNothingPrivate(text);
  });

  it("accepts a recording at the size limit with the most names", async () => {
    const body = bodyOf({ audio: recording("webm", MAX_AUDIO_BYTES), names: Array.from({ length: 20 }, () => "é".repeat(3)) });
    expect((await send(new FakeAi([{ reply: whisperReply(SPOKEN) }]), { body })).response.status).toBe(200);
  });

  it("refuses another access group, and a user with no account", async () => {
    const users = await signToken(pair, validClaims({ AccessGroup: "Users", MasterAccountId: "7" }));
    expect((await send(new FakeAi([]), { cookie: users })).response.status).toBe(403);
    const { response, text } = await send(new FakeAi([]), { cookie: await signToken(pair, validClaims()) });
    expect([response.status, JSON.parse(text)]).toMatchObject([403, { error: "no_account" }]);
  });
});

describe("the errors of the transcribe route", () => {
  it.each<[string, unknown, number, string]>([
    ["a rate limit", platformError(429, "3040: Synthetic platform text"), 429, "rate-limited"],
    ["a time limit", platformError(504, "Synthetic platform text"), 504, "time-limit"],
    ["an outage", platformError(503, "Synthetic platform text"), 502, "unavailable"],
    ["a recording that the model cannot read", new Error("3030: Synthetic platform text"), 422, "unreadable-audio"],
    ["another failure", new Error("Synthetic platform text"), 502, "failed"],
  ])("gives a status and a kind for %s", async (_, error, status, kind) => {
    const { response, text } = await send(new FakeAi([{ error }]));
    expect(response.status).toBe(status);
    expect(JSON.parse(text)).toEqual({ error: kind, message: expect.any(String) });
    expect(events).toMatchObject([{ route: "transcribe", status }]);
    // The cost of a failed call is not known. It is never zero.
    expect(events[0]).not.toHaveProperty("neurons");
    expect(events[0]).not.toHaveProperty("audioMs");
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toContain("transcribe.model_error");
    expectNothingPrivate(text);
  });

  it("gives a kind when no model is there, and for a bad reply", async () => {
    const none = await send(undefined);
    expect([none.response.status, JSON.parse(none.text)]).toMatchObject([502, { error: "no-binding" }]);
    const bad = await send(new FakeAi([{ reply: { transcript: SPOKEN } }]));
    expect([bad.response.status, JSON.parse(bad.text)]).toMatchObject([502, { error: "bad-reply" }]);
    expectNothingPrivate(none.text, bad.text);
  });
});

describe("the usage event of a transcription", () => {
  it("has the length of the audio and its cost, and the reply names it", async () => {
    const { response } = await send(new FakeAi([{ reply: whisperReply(SPOKEN, 60, 41.5) }]));
    expect(events).toHaveLength(1);
    const event = events[0] as ModelCallEvent;
    expect(checkUsageEvent(event)).toEqual({ ok: true, event });
    expect(event).toMatchObject({
      kind: "model-call", route: "transcribe", task: "transcribe", workflow: "voice", model: WHISPER, outcome: "ok", status: 200, jobId: JOB,
      siteId: 7, userId: 42, audioMs: 60000, fileBytes: 60, requestBytes: new TextEncoder().encode(JSON.stringify(bodyOf())).length,
    });
    // The platform bills the whole recording, silence included.
    expect(event.neurons).toBeCloseTo(46.63, 6);
    for (const key of ["promptTokens", "completionTokens", "cachedPromptTokens"]) expect(event).not.toHaveProperty(key);
    expect(response.headers.get("X-Assist-Usage-Event")).toBe(event.eventId);
  });

  it("has no cost when the model gave no length", async () => {
    await send(new FakeAi([{ reply: { text: SPOKEN } }]));
    expect(events).toMatchObject([{ outcome: "ok" }]);
    expect(events[0]).not.toHaveProperty("neurons");
  });

  it("says stopped when the page leaves", async () => {
    const page = new AbortController();
    const ai: AiBinding = { run: () => new Promise(() => undefined) };
    const sent = send(ai, { signal: page.signal });
    await new Promise((resolve) => setTimeout(resolve, 20));
    page.abort();
    expect((await sent).response.status).toBe(499);
    expect(events).toMatchObject([{ route: "transcribe", outcome: "stopped", status: 499 }]);
    expectNothingPrivate();
  });
});

describe("the flag of the transcribe route", () => {
  it.each<[string, string | undefined]>([["absent", undefined], ["false", "false"], ["TRUE", "TRUE"], ["1", "1"]])("gives 404 with the flag %s, and does not read the body", async (_, flag) => {
    const ai = new FakeAi([]);
    const { response, request, text } = await send(ai, { env: { CHAT_ENABLED: flag } });
    expect([response.status, JSON.parse(text)]).toEqual([404, { error: "not_found" }]);
    expect(request.bodyUsed).toBe(false);
    expect(ai.calls).toEqual([]);
    expect(limiter.counts.size).toBe(0);
    expect(events).toEqual([]);
  });

  it("gives 404 in local dev mode too", async () => {
    expect((await send(new FakeAi([]), { site: LOCAL, cookie: null, env: { CHAT_ENABLED: undefined } })).response.status).toBe(404);
  });

  it("checks the session first, and does not read the body without one", async () => {
    const { response, request } = await send(new FakeAi([]), { cookie: null, env: { CHAT_ENABLED: undefined } });
    expect([response.status, request.bodyUsed]).toEqual([401, false]);
  });
});

describe("the rate limit of the transcribe route", () => {
  it("refuses a user over the limit before it reads the body, and keeps another user free", async () => {
    limiter = fakeLimiter(2);
    const ai = new FakeAi([{ reply: whisperReply(SPOKEN) }, { reply: whisperReply(SPOKEN) }, { reply: whisperReply(SPOKEN) }]);
    for (let index = 0; index < 2; index += 1) expect((await send(ai)).response.status).toBe(200);
    const { response, request, text } = await send(ai);
    // The code is not the one of a busy model.
    expect([response.status, JSON.parse(text)]).toEqual([429, { error: "too-many-requests", message: expect.any(String) }]);
    expect(request.bodyUsed).toBe(false);
    expect(ai.calls).toHaveLength(2);
    const other = await signToken(pair, validClaims({ MasterAccountId: "7", UserId: "43", sub: "43" }));
    expect((await send(ai, { cookie: other })).response.status).toBe(200);
    expect([...limiter.counts]).toEqual([["42", 3], ["43", 1]]);
    expect(logged()).toEqual([]);
  });

  // A lost binding must never remove the limit.
  it.each<[string, Partial<Env>]>([
    ["absent", { TRANSCRIBE_RATE_LIMIT: undefined }],
    ["broken", { TRANSCRIBE_RATE_LIMIT: { limit: () => Promise.reject(new Error("Private text 42")) } }],
  ])("gives 503 and calls no model when the binding is %s", async (_, env) => {
    const ai = new FakeAi([]);
    const { response, text } = await send(ai, { env });
    expect([response.status, JSON.parse(text)]).toEqual([503, { error: "limit_unavailable", message: expect.any(String) }]);
    expect(ai.calls).toEqual([]);
    expect(logged()).toEqual([]);
  });

  it("uses no limit in local dev mode, because it has no verified user", async () => {
    const { response } = await send(new FakeAi([{ reply: whisperReply(SPOKEN) }]), { site: LOCAL, cookie: null, env: { TRANSCRIBE_RATE_LIMIT: undefined } });
    expect(response.status).toBe(200);
  });
});
