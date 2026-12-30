import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { callPart, choicesReply, FakeAi, fakeStream, firstPart, platformError, reasoningPart, sse, SSE_DONE, textPart, totalParts, type FakeAiStep } from "../../../test/fake-ai";
import { fakeLimiter } from "../../../test/fake-limiter";
import { fakeUsageSink, type FakeUsageSink } from "../../../test/fake-usage-sink";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { CHAT_TOOLS, toolDefinitions } from "../../domain/chat/registry";
import { chatEvents, type ChatEvent } from "../../domain/chat/stream";
import { checkUsageEvent, type ModelCallEvent } from "../../domain/usage/event";
import worker, { type Env } from "../index";
import type { AiBinding } from "../model";
import { CHAT_SYSTEM_TEXT } from "../prompts/chat";
import type { UsageSink } from "../usage/sink";
import { MAX_BODY_BYTES, MODEL_WINDOW_TOKENS } from "./act";
import { CHAT_EFFORTS, SILENCE_MS, THINKING_MS } from "./chat";

// Synthetic values only. The Worker gets a fake AI and a fake sink.

let sink: UsageSink;
vi.mock("../usage/arden-sink", () => ({ ardenSink: () => ({ deliver: (event: never) => sink.deliver(event) }) }));

const MODEL = "@cf/zai-org/glm-5.3";
const DEV = "https://acme.dev.schemeserve.com";
const LOCAL = "http://127.0.0.1:8787";
const JOB = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const PRIVATE = "A private question";
const REPLY = "A private reply";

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
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const logged = () => consoles.flatMap((spy) => spy.mock.calls.map((call) => call.join(" ")));

const chatBody = (over: Record<string, unknown> = {}) => ({ messages: [{ role: "user", content: PRIVATE }], mode: "fast", tools: ["find_scheme"], hasLabels: false, ...over });

type Options = { site?: string; body?: unknown; raw?: string; cookie?: string | null; origin?: string | null; type?: string; method?: string; signal?: AbortSignal; length?: string; env?: Partial<Env> };

// Send one request. settled resolves when each task of waitUntil ends, also a task that a task added.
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
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
    CHAT_ENABLED: "true",
    CHAT_RATE_LIMIT: limiter,
    ...options.env,
  };
  const method = options.method ?? "POST";
  const request = new Request(`${site}/apps/assist/api/chat`, {
    method,
    headers,
    signal: options.signal,
    ...(method === "GET" ? {} : { body: options.raw ?? JSON.stringify(options.body ?? chatBody()) }),
  });
  const tasks: Promise<unknown>[] = [];
  const response = await worker.fetch(request, env, { waitUntil: (task) => void tasks.push(task) });
  const settled = async () => {
    for (let index = 0; index < tasks.length; index++) await tasks[index];
  };
  return { response, settled, request };
}

async function read(response: Response): Promise<ChatEvent[]> {
  const list: ChatEvent[] = [];
  for await (const event of chatEvents(response.body)) list.push(event);
  return list;
}

const streamStep = (...parts: unknown[]): FakeAiStep => ({ reply: fakeStream([...parts.map(sse), SSE_DONE]).stream });
const good = () => streamStep(firstPart(), reasoningPart("Private thoughts"), textPart(REPLY), textPart(".", "stop"), ...totalParts(600, 30, 100));

// A platform stream that the test feeds part by part.
function liveModel() {
  let platform!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (platform = controller) });
  return {
    ai: new FakeAi([{ reply: stream }]),
    push: (...parts: unknown[]) => platform.enqueue(new TextEncoder().encode(parts.map(sse).join(""))),
    close: () => platform.close(),
  };
}

describe("POST /apps/assist/api/chat", () => {
  it("puts the date of the browser after the fixed part of the system message", async () => {
    const ai = new FakeAi([good()]);
    await read((await send(ai, { body: chatBody({ today: "2026-12-24", caseOpen: false, caseShared: false }) })).response);
    expect(ai.calls[0]!.inputs.messages).toEqual([{ role: "system", content: `${CHAT_SYSTEM_TEXT}\nToday is Thursday 24 December 2026. The Monday of this week is 21 December 2026.\nNo case is open in the page.` }, { role: "user", content: PRIVATE }]);
  });

  it("tells the model of labels, also for a page of an older version that does not say if it has them", async () => {
    for (const [hasLabels, expected] of [[true, true], [undefined, true], [false, false]] as const) {
      const ai = new FakeAi([good()]);
      await read((await send(ai, { body: chatBody({ hasLabels }) })).response);
      expect(JSON.stringify(ai.calls[0]!.inputs.messages).includes("can have a label in square brackets"), String(hasLabels)).toBe(expected);
    }
  });

  it("streams the reply, and sends the system message, the registry tools, and the effort of the Worker", async () => {
    const ai = new FakeAi([good()]);
    const { response } = await send(ai);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/x-ndjson");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await read(response)).toEqual([
      { type: "thinking" },
      { type: "text", text: REPLY },
      { type: "text", text: "." },
      { type: "end", end: "complete", calls: [] },
    ]);
    const tools = toolDefinitions(["find_scheme"]);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs).toMatchObject({
      messages: [{ role: "system", content: CHAT_SYSTEM_TEXT }, { role: "user", content: PRIVATE }],
      tools: tools.ok && tools.tools,
      reasoning_effort: "high",
      stream: true,
    });
  });

  // The injection boundary, point 8 (slice 13 Task 20).
  it("sends no token, key, or header of the request or the environment to the model", async () => {
    const ai = new FakeAi([good()]);
    const { response, request } = await send(ai, { body: chatBody({ tools: CHAT_TOOLS.map(({ name }) => name) }) });
    expect(response.status).toBe(200);
    expect(ai.calls).toHaveLength(1);
    const sent = JSON.stringify(ai.calls);
    const keys = JSON.parse(bundle(pair, "public")) as unknown;
    const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.values(value).flatMap(strings) : []);
    const secrets = [token, ...token.split("."), ...strings(keys).filter((text) => text.length > 8), ISSUER, AUDIENCE, "ss_access", ...["Cookie", "Origin"].map((name) => request.headers.get(name)!)];
    expect(secrets.length).toBeGreaterThan(8);
    expect(secrets.filter((secretText) => sent.includes(JSON.stringify(secretText).slice(1, -1)))).toEqual([]);
    expect(Object.keys(ai.calls[0]!.inputs).sort()).toEqual(["messages", "reasoning_effort", "stream", "stream_options", "tool_choice", "tools"]);
  });

  // The browser keeps the id in the conversation, and the hiding of personal data does not read it.
  it("gives the browser no id that the model made", async () => {
    const call = { index: 0, id: "Quillet Exampleton", name: "find_scheme", arguments: "{}" };
    const ai = new FakeAi([streamStep(callPart([call, { ...call, index: 1 }], "tool_calls"))]);
    const events = await read((await send(ai)).response);
    expect(JSON.stringify(events)).not.toContain("Exampleton");
    const end = events.at(-1);
    expect(end).toMatchObject({ type: "end", end: "complete", calls: [{ name: "find_scheme" }, { name: "find_scheme" }] });
  });

  it("uses max for Deep, and high for Fast until E7", async () => {
    expect(CHAT_EFFORTS).toEqual({ fast: "high", deep: "max" });
    const ai = new FakeAi([good()]);
    await read((await send(ai, { body: chatBody({ mode: "deep" }) })).response);
    expect(ai.calls[0]!.inputs.reasoning_effort).toBe("max");
  });

  it("gives the tool calls of the reply", async () => {
    const call = { id: "call-1", name: "find_scheme", arguments: '{"text":"Shop"}' };
    const { response } = await send(new FakeAi([streamStep(firstPart(), callPart([{ index: 0, ...call }], "tool_calls"))]));
    expect(await read(response)).toEqual([{ type: "end", end: "complete", calls: [{ ...call, id: expect.any(String) }] }]);
  });

  it("works in local dev mode, with no usage event", async () => {
    const { response, settled } = await send(new FakeAi([good()]), { site: LOCAL, cookie: null });
    expect(response.headers.has("X-Assist-Usage-Event")).toBe(false);
    expect((await read(response)).at(-1)).toEqual({ type: "end", end: "complete", calls: [] });
    await settled();
    expect(events).toEqual([]);
  });

  it("gives each part to the browser before the model ends", async () => {
    const model = liveModel();
    const { response } = await send(model.ai);
    const list = chatEvents(response.body);
    model.push(textPart("One"));
    expect((await list.next()).value).toEqual({ type: "text", text: "One" });
    model.push(textPart("Two", "stop"));
    expect((await list.next()).value).toEqual({ type: "text", text: "Two" });
    model.close();
    expect((await list.next()).value).toEqual({ type: "end", end: "complete", calls: [] });
  });
});

describe("while the model thinks", () => {
  // Start a chat with fake timers. seen holds the events that the browser has so far.
  async function thinking() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const model = liveModel();
    const { response, settled } = await send(model.ai);
    const seen: ChatEvent[] = [];
    const ended = (async () => {
      for await (const event of chatEvents(response.body)) seen.push(event);
    })();
    const after = async (ms: number, ...parts: unknown[]) => {
      await vi.advanceTimersByTimeAsync(ms);
      if (parts.length > 0) model.push(...parts);
      // The stream passes some promises and tasks. Let them run.
      for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
      return seen.map((event) => (event.type === "text" ? event.text : event.type));
    };
    return { model, seen, ended, settled, after };
  }

  it("says so at the first reasoning part, and then at most every 5 s, with no reasoning text", async () => {
    expect(THINKING_MS).toBe(5_000);
    const { model, seen, ended, after } = await thinking();
    expect(await after(0, firstPart(), reasoningPart("Private thought"))).toEqual(["thinking"]);
    expect(await after(2_000, reasoningPart("Private thought"))).toHaveLength(1);
    expect(await after(2_999, reasoningPart("Private thought"))).toHaveLength(1);
    expect(await after(1, reasoningPart("Private thought"))).toHaveLength(2);
    expect(await after(1_000, reasoningPart("Private thought"))).toHaveLength(2);
    expect(await after(0, textPart("Hi", "stop"))).toEqual(["thinking", "thinking", "Hi"]);
    model.close();
    await ended;
    expect(seen.filter((event) => event.type === "thinking")).toEqual([{ type: "thinking" }, { type: "thinking" }]);
  });

  it("gives the text at once and no thinking event for a chunk that has both", async () => {
    const { after } = await thinking();
    expect(await after(0, reasoningPart("Private thought"), textPart("Hi"))).toEqual(["Hi"]);
  });

  it("keeps the connection busy each 15 s when nothing goes to the browser, until the end", async () => {
    expect(SILENCE_MS).toBe(15_000);
    const { model, ended, settled, after } = await thinking();
    expect(await after(14_999)).toEqual([]);
    expect(await after(1)).toEqual(["thinking"]);
    expect(await after(15_000)).toEqual(["thinking", "thinking"]);
    // A text starts the time again.
    expect(await after(10_000, textPart("Hi"))).toHaveLength(3);
    expect(await after(14_999)).toHaveLength(3);
    expect(await after(1, textPart(".", "stop"))).toEqual(["thinking", "thinking", "Hi", "thinking", "."]);
    model.close();
    await ended;
    await settled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the checks of the chat route", () => {
  it.each<[string, Options, number, string]>([
    ["a GET", { method: "GET" }, 405, "method_not_allowed"],
    ["no cookie", { cookie: null }, 401, "unauthenticated"],
    ["no Origin", { origin: null }, 403, "forbidden_origin"],
    ["another SchemeServe origin", { origin: "https://other.dev.schemeserve.com" }, 403, "forbidden_origin"],
    ["another media type", { type: "text/plain" }, 415, "unsupported_media_type"],
    ["a body that is not JSON", { raw: "{" }, 400, "bad_request"],
    ["an effort", { body: chatBody({ effort: "low" }) }, 400, "bad_request"],
    ["an unknown tool", { body: chatBody({ tools: ["confirm"] }) }, 400, "bad_request"],
    ["a system message", { body: chatBody({ messages: [{ role: "system", content: PRIVATE }] }) }, 400, "bad_request"],
    ["a large Content-Length", { length: String(MAX_BODY_BYTES + 1) }, 413, "too_large"],
    ["a body over the limit", { raw: " ".repeat(MAX_BODY_BYTES + 1) }, 413, "too_large"],
    ["a conversation over the window", { body: chatBody({ messages: [{ role: "user", content: "a".repeat(MODEL_WINDOW_TOKENS * 3) }] }) }, 413, "too_large_for_model"],
  ])("refuses %s, with no model call", async (_, options, status, error) => {
    const ai = new FakeAi([]);
    const { response, settled } = await send(ai, options);
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ error });
    expect(text).not.toContain(PRIVATE);
    await settled();
    expect(ai.calls).toEqual([]);
    expect(events).toEqual([]);
  });

  it("refuses another access group, and a user with no account", async () => {
    const users = await signToken(pair, validClaims({ AccessGroup: "Users", MasterAccountId: "7" }));
    expect((await send(new FakeAi([]), { cookie: users })).response.status).toBe(403);
    const { response } = await send(new FakeAi([]), { cookie: await signToken(pair, validClaims()) });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "no_account" });
  });
});

describe("the errors of the chat route", () => {
  it.each<[string, unknown, number, string]>([
    ["a rate limit", platformError(429, "3040: Synthetic platform text"), 429, "rate-limited"],
    ["a time limit", platformError(504, "Synthetic platform text"), 504, "time-limit"],
    ["an outage", platformError(503, "Synthetic platform text"), 502, "unavailable"],
    ["another failure", new Error("Synthetic platform text"), 502, "failed"],
  ])("gives a status and a kind for %s before the stream", async (_, error, status, kind) => {
    const { response, settled } = await send(new FakeAi([{ error }]));
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: kind, message: expect.any(String) });
    expect(text).not.toContain("Synthetic");
    await settled();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ route: "chat", status });
    expect(response.headers.get("X-Assist-Usage-Event")).toBe(events[0]!.eventId);
  });

  it("gives a kind when no model is there, or when the reply is not a stream", async () => {
    const none = (await send(undefined)).response;
    expect([none.status, await none.json()]).toMatchObject([502, { error: "no-binding" }]);
    const whole = (await send(new FakeAi([{ whole: choicesReply(REPLY) }]))).response;
    expect([whole.status, await whole.json()]).toMatchObject([502, { error: "bad-reply" }]);
  });

  it.each<[string, unknown, string, string]>([
    ["a rate limit", platformError(429, "Synthetic platform text"), "rate-limited", "rate-limited"],
    ["a time limit", platformError(504, "Synthetic platform text"), "time-limit", "unavailable"],
    ["another failure", new Error("Synthetic platform text"), "failed", "failed"],
  ])("gives a typed last event for %s during the stream", async (_, error, kind, outcome) => {
    const { response, settled } = await send(new FakeAi([{ reply: fakeStream([sse(firstPart()), sse(textPart(REPLY))], { error }).stream }]));
    expect(response.status).toBe(200);
    const text = await response.clone().text();
    expect(text).not.toContain("Synthetic");
    expect(await read(response)).toEqual([{ type: "text", text: REPLY }, { type: "error", error: kind, message: expect.any(String) }]);
    await settled();
    expect(events).toMatchObject([{ status: 200, outcome }]);
  });

  it("tells a cut reply apart from an error", async () => {
    const { response, settled } = await send(new FakeAi([{ reply: fakeStream([sse(firstPart()), sse(textPart(REPLY))]).stream }]));
    expect(await read(response)).toEqual([{ type: "text", text: REPLY }, { type: "end", end: "cut" }]);
    await settled();
    expect(events).toMatchObject([{ status: 200, outcome: "cut" }]);
  });

  it("stops a reply that repeats itself, with the text before it, no tool call, and no text in the usage event or the log", async () => {
    const parts = [textPart(REPLY), callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: "{}" }]), ...Array.from({ length: 400 }, () => reasoningPart("Private thoughts again. "))];
    const { response, settled } = await send(new FakeAi([streamStep(firstPart(), ...parts, callPart([], "tool_calls"), ...totalParts(600, 30))]));
    expect(response.status).toBe(200);
    const list = await read(response);
    expect(list.filter(({ type }) => type !== "thinking")).toEqual([{ type: "text", text: REPLY }, { type: "error", error: "repeated", message: expect.any(String) }]);
    await settled();
    expect(events).toMatchObject([{ status: 200, outcome: "repeated" }]);
    expect(logged()).toEqual([JSON.stringify({ event: "chat.model_error", kind: "repeated" })]);
    expect(JSON.stringify([events, logged()])).not.toMatch(/private (reply|thoughts)/i);
  });

  it("logs the kind and the numbers of a failure, and no text", async () => {
    const steps: FakeAiStep[] = [
      good(),
      { error: platformError(429, "3040: Synthetic platform text") },
      { reply: fakeStream([sse(textPart(REPLY))], { error: platformError(504, "Synthetic platform text") }).stream },
    ];
    for (const step of steps) {
      const { response, settled } = await send(new FakeAi([step]));
      await response.text();
      await settled();
    }
    expect(logged()).toEqual([
      JSON.stringify({ event: "chat.model_error", kind: "rate-limited", status: 429, code: 3040 }),
      JSON.stringify({ event: "chat.model_error", kind: "time-limit", status: 504 }),
    ]);
  });
});

describe("the usage event of a chat", () => {
  it("has the tokens, the bytes, and the duration of the whole stream, and the reply names it", async () => {
    let time = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => time);
    const model = liveModel();
    const { response, settled } = await send(model.ai);
    model.push(firstPart());
    model.push(textPart("Half 😀"));
    const text = response.text();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(events).toEqual([]);
    time += 60_000;
    model.push(textPart(".", "stop"), ...totalParts(600, 30, 100));
    model.close();
    await settled();

    expect(events).toHaveLength(1);
    const event = events[0] as ModelCallEvent;
    expect(checkUsageEvent(event)).toEqual({ ok: true, event });
    expect(event).toMatchObject({
      kind: "model-call", route: "chat", task: "chat", workflow: "chat", model: MODEL, effort: "high", outcome: "ok", status: 200, jobId: JOB, siteId: 7, userId: 42,
      durationMs: 60_000, wallMs: 60_000, promptTokens: 600, cachedPromptTokens: 100, completionTokens: 30,
      requestBytes: new TextEncoder().encode(JSON.stringify(chatBody())).length,
      responseBytes: new TextEncoder().encode(await text).length,
    });
    expect(event.neurons).toBeGreaterThan(0);
    expect(response.headers.get("X-Assist-Usage-Event")).toBe(event.eventId);
    expect(JSON.stringify(event)).not.toContain("Half");
  });
});

describe("when the browser leaves", () => {
  const waiting = () => fakeStream([sse(firstPart()), sse(textPart(REPLY))], "wait");
  const stopped = { route: "chat", outcome: "stopped", status: 200, completionTokens: 2 };

  it("stops the model call and sends the event after an abort of the request", async () => {
    const browser = new AbortController();
    const model = waiting();
    const { response, settled } = await send(new FakeAi([{ reply: model.stream }]), { signal: browser.signal });
    await chatEvents(response.body).next();
    browser.abort();
    await settled();
    expect(model.cancelled()).toBe(true);
    expect(events).toMatchObject([stopped]);
  });

  it("stops the model call and sends the event after a cancel of the reply", async () => {
    const model = waiting();
    const { response, settled } = await send(new FakeAi([{ reply: model.stream }]));
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await settled();
    expect(model.cancelled()).toBe(true);
    expect(events).toMatchObject([stopped]);
  });

  it("stops the wait for a model that does not answer yet", async () => {
    const browser = new AbortController();
    const ai: AiBinding = { run: () => new Promise(() => undefined) };
    const sent = send(ai, { signal: browser.signal });
    await new Promise((resolve) => setTimeout(resolve, 20));
    browser.abort();
    const { response, settled } = await sent;
    expect(response.status).toBe(499);
    await settled();
    expect(events).toMatchObject([{ route: "chat", outcome: "stopped", status: 499 }]);
  });

  // The platform can give no sign. A write must then not wait for the browser.
  it("ends the call and sends the event when nobody reads the reply", async () => {
    const parts = Array.from({ length: 200 }, () => textPart("word "));
    const { settled } = await send(new FakeAi([streamStep(firstPart(), ...parts, textPart(".", "stop"), ...totalParts(600, 201))]));
    await settled();
    expect(events).toMatchObject([{ outcome: "ok", completionTokens: 201 }]);
  });
});

describe("the flag of the chat route", () => {
  it.each<[string, string | undefined]>([["absent", undefined], ["false", "false"], ["TRUE", "TRUE"], ["1", "1"]])("gives 404 with the flag %s, and does not read the body", async (_, flag) => {
    const ai = new FakeAi([]);
    const { response, request } = await send(ai, { env: { CHAT_ENABLED: flag } });
    expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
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

describe("the rate limit of the chat route", () => {
  it("refuses a user over the limit before it reads the body, and keeps another user free", async () => {
    limiter = fakeLimiter(2);
    const ai = new FakeAi([good(), good(), good()]);
    for (let index = 0; index < 2; index += 1) expect((await send(ai)).response.status).toBe(200);
    const { response, request } = await send(ai);
    // The code is not the one of a busy model.
    expect([response.status, await response.json()]).toEqual([429, { error: "too-many-requests", message: expect.any(String) }]);
    expect(request.bodyUsed).toBe(false);
    expect(ai.calls).toHaveLength(2);
    const other = await signToken(pair, validClaims({ MasterAccountId: "7", UserId: "43", sub: "43" }));
    expect((await send(ai, { cookie: other })).response.status).toBe(200);
    expect([...limiter.counts]).toEqual([["42", 3], ["43", 1]]);
    expect(logged()).toEqual([]);
  });

  // A lost binding must never remove the limit.
  it.each<[string, Partial<Env>]>([
    ["absent", { CHAT_RATE_LIMIT: undefined }],
    ["broken", { CHAT_RATE_LIMIT: { limit: () => Promise.reject(new Error("Private text 42")) } }],
  ])("gives 503 and calls no model when the binding is %s", async (_, env) => {
    const ai = new FakeAi([]);
    const { response } = await send(ai, { env });
    expect([response.status, await response.json()]).toEqual([503, { error: "limit_unavailable", message: expect.any(String) }]);
    expect(ai.calls).toEqual([]);
    expect(logged()).toEqual([]);
  });

  it("uses no limit in local dev mode, because it has no verified user", async () => {
    const { response } = await send(new FakeAi([good()]), { site: LOCAL, cookie: null, env: { CHAT_RATE_LIMIT: undefined } });
    expect(response.status).toBe(200);
  });
});
