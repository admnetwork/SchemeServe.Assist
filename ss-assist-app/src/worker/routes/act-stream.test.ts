import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { choicesReply, clefChoiceReply, FakeAi, fakeStream, firstPart, platformError, reasoningPart, sse, SSE_DONE, textPart, totalParts, withUsage, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, bundle, ISSUER, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { ACT_ACCEPT, ACT_STREAM_TYPE, ACT_WORKING_LINE, actPhaseLine, wholeActReply } from "../../domain/act-stream";
import { USAGE_EVENT_HEADER } from "../../domain/usage/job-context";
import { waitingPart, runParts } from "../../ui/privacy/personal-run";
import worker, { type Env } from "../index";
import { MODEL_SILENCE_LIMIT_MS } from "../model";
import { SILENCE_MS, THINKING_MS } from "./chat";

// Slice 11 Task 36: a long act call keeps the connection to the browser open. The real Worker runs with a fake model and a
// fake sink. All values are made up.

const DEV = "https://acme.dev.schemeserve.com";
let pair: TestKeyPair;
let token: string;
beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const BODY = { task: "find-personal", text: "Jane Testley runs the shop." };
const ITEMS = [{ kind: "Person", quote: "Jane Testley" }];
const NAMES = JSON.stringify({ items: ITEMS });

type Fake = ReturnType<typeof fakeStream>;
type Options = { body?: unknown; accept?: string; cookie?: string; signal?: AbortSignal };

async function send(steps: FakeAiStep[], { body = BODY, accept = ACT_ACCEPT, cookie = `ss_access=${token}`, signal }: Options = {}) {
  const ai = new FakeAi(steps);
  const events: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => (events.push(JSON.parse(String(init.body)) as Record<string, unknown>), new Response("true")));
  const env: Env = {
    DEPLOYMENT_ENV: "dev", ARDEN_LOG_DISABLED: "false", AI_MODEL: "@cf/zai-org/glm-5.3", AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "private")), JWT_SIGNING_KEY_B_STORE: secret("null"), JWT_ISSUER_STORE: secret(ISSUER), JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  const tasks: Promise<unknown>[] = [];
  const request = new Request(`${DEV}/apps/assist/api/act`, { method: "POST", headers: { "Content-Type": "application/json", Accept: accept, Origin: DEV, Cookie: cookie }, body: JSON.stringify(body), signal });
  const response = await worker.fetch(request, env, { waitUntil: (task) => void tasks.push(task) });
  // Each task of waitUntil, also a task that a task added.
  const settled = async () => {
    for (let count = -1; count !== tasks.length; ) {
      count = tasks.length;
      await Promise.all(tasks);
    }
  };
  return { ai, response, events, settled };
}

const typeOf = (response: Response) => response.headers.get("Content-Type")?.split(";")[0];
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

describe("POST /apps/assist/api/act, the streamed form", () => {
  it("sends a first line at once, and a line in each silence, for more than 5 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let platform!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (platform = controller) });
    const think = () => platform.enqueue(new TextEncoder().encode(sse(reasoningPart("Made-up thought"))));
    think();
    const { response, events, settled } = await send([{ reply: stream }]);
    expect([response.status, typeOf(response)]).toEqual([200, ACT_STREAM_TYPE]);
    const reader = response.body!.getReader();
    const next = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await next()).toBe(ACT_WORKING_LINE);
    // The model call went out, and then its first part came.
    expect(await next()).toBe(actPhaseLine("waiting"));
    expect(await next()).toBe(actPhaseLine("thinking"));
    // The clock of the phases stands still in this test, so no other line says that the model thinks.
    for (let time = 0; time < 400_000; time += SILENCE_MS) {
      think();
      const line = next();
      await vi.advanceTimersByTimeAsync(SILENCE_MS);
      expect(await line).toBe(ACT_WORKING_LINE);
    }
    await reader.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    await settled();
    expect(events).toHaveLength(1);
  });

  // Slice 11 Task 38.
  it("tells when the model thinks and when it writes, at a limited rate, and never what or how much", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    let platform!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (platform = controller) });
    const put = async (chunk: string) => {
      platform.enqueue(new TextEncoder().encode(chunk));
      await vi.advanceTimersByTimeAsync(THINKING_MS / 10);
    };
    const { response, settled } = await send([{ reply: stream }]);
    const text = response.text();
    await put(sse(firstPart()));
    for (let index = 0; index < 20; index += 1) await put(sse(reasoningPart("Made-up thought")));
    for (const piece of NAMES) await put(sse(textPart(piece)));
    for (const chunk of [sse(textPart("", "stop")), ...totalParts(600, 6, 512).map(sse), SSE_DONE]) await put(chunk);
    const lines = (await text).trimEnd().split("\n").filter((line) => line !== ACT_WORKING_LINE.trimEnd());
    vi.useRealTimers();
    await settled();
    const count = Math.ceil(NAMES.length / 10);
    expect(lines.slice(0, -1).map((line) => `${line}\n`)).toEqual([actPhaseLine("waiting"), ...Array.from({ length: 2 }, () => actPhaseLine("thinking")), ...Array.from({ length: count }, () => actPhaseLine("writing"))]);
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ type: "result", status: 200, body: { items: ITEMS } });
  });

  it("limits the lines when each part changes the phase", async () => {
    const parts = Array.from({ length: 50 }, () => [sse(reasoningPart("Made-up")), sse(textPart(" "))]).flat();
    const { response, settled } = await send([{ reply: fakeStream([sse(firstPart()), ...parts, sse(textPart(NAMES, "stop")), SSE_DONE]).stream }]);
    const text = await response.text();
    await settled();
    // The first parts can come before the stream of the reply starts, and then no line says that the model waits.
    expect(text.split("\n").filter((line) => line.includes("phase") && !line.includes("waiting"))).toEqual([actPhaseLine("thinking").trimEnd(), actPhaseLine("writing").trimEnd()]);
  });

  // Each step is a function, because a stream can be read one time only.
  it.each<[string, () => FakeAiStep, number, object]>([
    ["a good reply", () => ({ reply: withUsage(choicesReply(NAMES), 600, 30) }), 200, { items: ITEMS, issues: [] }],
    ["a reply that does not parse", () => ({ reply: choicesReply("{}") }), 200, { items: null }],
    ["a busy platform", () => ({ error: platformError(429, "AiError: 3040: Synthetic") }), 429, { error: "rate-limited", code: 3040 }],
    ["a platform that is not available", () => ({ error: platformError(503) }), 502, { error: "unavailable" }],
    ["a stream that breaks after a list that is valid JSON", () => ({ reply: fakeStream([sse(textPart(NAMES))]).stream }), 502, { error: "unavailable" }],
    ["a list that stopped at the limit of the model", () => ({ reply: fakeStream([sse(textPart(NAMES, "length")), SSE_DONE]).stream }), 502, { error: "bad-reply" }],
  ])("gives the same status and body in both forms, and one event with that status, for %s", async (_name, step, status, expected) => {
    quiet();
    const old = await send([step()], { accept: "application/json" });
    expect([old.response.status, typeOf(old.response)]).toEqual([status, "application/json"]);
    await old.settled();
    expect(old.events).toHaveLength(1);
    const { response, events, settled } = await send([step()]);
    expect([response.status, typeOf(response)]).toEqual([200, ACT_STREAM_TYPE]);
    const reply = await wholeActReply(response);
    const body = (await reply.json()) as object;
    expect(reply.status).toBe(status);
    expect(body).toMatchObject(expected);
    expect({ ...body, durationMs: 0 }).toEqual({ ...((await old.response.json()) as object), durationMs: 0 });
    await settled();
    expect(events).toMatchObject([{ messageId: reply.headers.get(USAGE_EVENT_HEADER), responseStatusCode: status }]);
  });

  // The figures of the usage event. The record of Arden holds each number as a text.
  const figures = (event: Record<string, unknown> | undefined) => {
    const { outcome, promptTokens, cachedPromptTokens, completionTokens, neurons } = event?.requestParameters as Record<string, string>;
    return { outcome, promptTokens, cachedPromptTokens, completionTokens, neurons: neurons === undefined ? undefined : Number(neurons) };
  };
  const neuronsFor = (input: number, cached: number, output: number) => ((input - cached) * 127273 + cached * 23636 + output * 400000) / 1_000_000;
  // Each part has 2 output tokens of its own.
  const PARTS = [sse(firstPart(600)), sse(reasoningPart("Made-up")), sse(reasoningPart(" thought"))];

  it("gives the event the tokens of the total, after some working lines, and gives one event only", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let platform!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (platform = controller) });
    const put = (chunk: string) => platform.enqueue(new TextEncoder().encode(chunk));
    PARTS.forEach(put);
    const { response, events, settled } = await send([{ reply: stream }]);
    const text = response.text();
    await vi.advanceTimersByTimeAsync(3 * SILENCE_MS);
    [sse(textPart(NAMES, "stop")), ...totalParts(600, 6, 512).map(sse), SSE_DONE].forEach(put);
    expect((await text).split("\n").filter((line) => `${line}\n` === ACT_WORKING_LINE)).toHaveLength(4);
    vi.useRealTimers();
    await settled();
    expect(events.map(figures)).toEqual([{ outcome: "ok", promptTokens: "600", cachedPromptTokens: "512", completionTokens: "6", neurons: neuronsFor(600, 512, 6) }]);
  });

  // The cached count comes at the end of a stream, so here it is absent, and not 0.
  it.each<[string, () => Fake, "leave" | "read", string, number]>([
    ["breaks", () => fakeStream(PARTS), "read", "unavailable", 502],
    ["has a read that fails", () => fakeStream(PARTS, { error: new Error("Synthetic") }), "read", "failed", 502],
    ["stops because the browser left", () => fakeStream(PARTS, "wait"), "leave", "stopped", 499],
  ])("gives the event the tokens of the parts so far when the stream %s", async (_name, make, way, outcome, status) => {
    quiet();
    const fake = make();
    const { response, events, settled } = await send([{ reply: fake.stream }]);
    if (way === "read") await response.text();
    else {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await response.body!.cancel();
    }
    await settled();
    expect(events).toMatchObject([{ responseStatusCode: status }]);
    expect(events.map(figures)).toEqual([{ outcome, promptTokens: "600", cachedPromptTokens: undefined, completionTokens: "4", neurons: neuronsFor(600, 0, 4) }]);
  });

  it("gives each automatic new try an event of its own", async () => {
    quiet();
    const steps: FakeAiStep[] = [{ reply: fakeStream(PARTS).stream }, { reply: withUsage(choicesReply(NAMES), 600, 30) }];
    const all: Record<string, unknown>[] = [];
    const parts = await runParts({
      send: async (_url, init) => {
        const { response, events, settled } = await send([steps.shift()!], { body: JSON.parse(String(init.body)) as unknown });
        const reply = await wholeActReply(response);
        await settled();
        all.push(...events);
        return reply;
      },
      signal: new AbortController().signal,
      current: () => true,
      text: BODY.text,
      parts: [waitingPart({ number: 1, start: 0, end: BODY.text.length, fromLine: 1, toLine: 1 })],
      onProgress: () => undefined,
      retryWaits: { firstDelayMs: 0, stepMs: 0 },
    });
    expect(parts).toMatchObject([{ state: "answered", items: ITEMS }]);
    expect(all.map(figures)).toMatchObject([{ outcome: "unavailable", completionTokens: "4" }, { outcome: "ok", completionTokens: "30" }]);
    expect(new Set(all.map(({ messageId }) => messageId)).size).toBe(2);
  });

  it("uses the streamed form for a task of Clef too", async () => {
    const body = { task: "choose-option", kind: "gate", question: "Loss of rent cover?", evidence: "Rent of £9,000 each year.", options: ["Yes", "No"] };
    const { response } = await send([{ reply: clefChoiceReply({ option_1: 0.9, option_2: 0.1 }) }], { body });
    expect(typeOf(response)).toBe(ACT_STREAM_TYPE);
    // Clef has no stream, so nothing tells a phase.
    const onLine = vi.fn();
    expect(await (await wholeActReply(response, onLine)).json()).toMatchObject({ option: "Yes" });
    expect(onLine.mock.calls).toEqual([[undefined]]);
  });

  it.each<[string, () => Options, number]>([
    ["a body that is not valid", () => ({ body: { ...BODY, more: 1 } }), 400],
    ["no session", () => ({ cookie: "none=1" }), 401],
    ["a body that is too large", () => ({ body: { ...BODY, text: "x".repeat(10 * 1024 * 1024) } }), 413],
  ])("refuses %s with a normal reply and no call", async (_name, options, status) => {
    const { ai, response } = await send([], options());
    expect([response.status, typeOf(response), ai.calls.length]).toEqual([status, "application/json", 0]);
  });

  it.each([ACT_ACCEPT, "application/json"])("stops the model call and reports 499 when the browser leaves, for Accept %s", async (accept) => {
    const warn = quiet();
    const browser = new AbortController();
    const fake = fakeStream([sse(firstPart()), sse(reasoningPart("Made-up thought"))], "wait");
    const sent = send([{ reply: fake.stream }], { accept, signal: browser.signal });
    await vi.waitFor(() => expect(fake.stream.locked).toBe(true));
    browser.abort();
    const { events, settled } = await sent;
    await settled();
    expect(fake.cancelled()).toBe(true);
    expect(events).toMatchObject([{ responseStatusCode: 499 }]);
    expect(JSON.stringify(events)).toContain("stopped");
    expect(warn).not.toHaveBeenCalled();
  });

  it("stops the model call when only the reply stream is cancelled", async () => {
    const fake = fakeStream([sse(firstPart())], "wait");
    const { response, events, settled } = await send([{ reply: fake.stream }]);
    await response.body!.cancel();
    await settled();
    expect(fake.cancelled()).toBe(true);
    expect(events).toMatchObject([{ responseStatusCode: 499 }]);
  });

  it("logs nothing of a reply or of the reasoning", async () => {
    const logs = (["log", "warn", "error", "info"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const broken = fakeStream([sse(reasoningPart("Testley thought")), sse(textPart(NAMES))]);
    const { response, events, settled } = await send([{ reply: broken.stream }]);
    const text = await response.text();
    await settled();
    expect(text).toContain('"status":502');
    expect(JSON.stringify([text, events, logs.map((log) => log.mock.calls)])).not.toContain("Testley");
  });

  it("stops a call whose model gave no sign, also while the working lines go out, and gives one event", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    quiet();
    const { response, events, settled } = await send([{ reply: fakeStream(PARTS, "wait").stream }]);
    const text = response.text();
    await vi.advanceTimersByTimeAsync(MODEL_SILENCE_LIMIT_MS);
    const lines = (await text).trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines.filter((line) => line.type === "working" && line.phase === undefined).length).toBeGreaterThan(5);
    expect(lines.at(-1)).toMatchObject({ type: "result", status: 502, body: { error: "unavailable", silent: true } });
    vi.useRealTimers();
    await settled();
    expect(events.map((event) => figures(event).outcome)).toEqual(["unavailable"]);
  });
});
