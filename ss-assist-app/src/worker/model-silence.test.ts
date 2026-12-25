import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAi, SSE_DONE, firstPart, reasoningPart, sse, textPart, totalParts } from "../../test/fake-ai";
import { MODEL_SILENCE_LIMIT_MS, ModelError, ModelStopped, workersAiModel, type ChunkTimes, type ModelCallReport } from "./model";
import { findPersonalRequest } from "./prompts/find-personal";
import { readPageRequest } from "./prompts/read-page";

// A model call that gives no sign for MODEL_SILENCE_LIMIT_MS stops. A call that sends parts never stops. All values are made up.

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const VALUE = '{"items":[{"kind":"Person","quote":"Jane Testley"}]}';
const THOUGHT = sse(reasoningPart("Made-up thought"));
const END = [sse(textPart(VALUE, "stop")), ...totalParts(600, 30).map(sse), SSE_DONE];
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// One call whose stream opens and sends when the test says so.
function start(signal?: AbortSignal, request = findPersonalRequest("Jane Testley runs the shop.")) {
  let platform!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (platform = controller), cancel: () => void (cancelled = true) });
  let open!: (stream: unknown) => void;
  let refuse!: (error: unknown) => void;
  const AI = { run: () => new Promise<unknown>((resolve, reject) => ([open, refuse] = [resolve, reject])) };
  const reports: { report: ModelCallReport; times: ChunkTimes | undefined }[] = [];
  const phases: string[] = [];
  const reply = workersAiModel({ AI, AI_MODEL: "@cf/zai-org/glm-5.3" }, Date.now, (report, times) => reports.push({ report, times })).run(request, signal, (phase) => phases.push(phase));
  let ended: unknown;
  reply.then((value) => (ended = value), (error: unknown) => (ended = error));
  return { open: () => open(stream), refuse: (error: unknown) => refuse(error), put: (...chunks: string[]) => chunks.forEach((chunk) => platform.enqueue(new TextEncoder().encode(chunk))), close: () => platform.close(), reports, phases, ended: () => ended, cancelled: () => cancelled };
}
const SILENT = { name: "ModelError", kind: "unavailable", silent: true };

describe("a model call with no sign", () => {
  it("stops after the limit when the platform never opens the stream, and cancels a stream that comes later", async () => {
    const call = start();
    await wait(MODEL_SILENCE_LIMIT_MS - 1);
    expect(call.ended()).toBeUndefined();
    await wait(1);
    expect(call.ended()).toBeInstanceOf(ModelError);
    expect(call.ended()).toMatchObject(SILENT);
    expect(call.reports).toEqual([{ report: expect.objectContaining({ outcome: "unavailable", durationMs: MODEL_SILENCE_LIMIT_MS }), times: { firstChunkMs: null, longestGapMs: null } }]);
    call.open();
    await wait(0);
    expect(call.cancelled()).toBe(true);
    expect(call.reports).toHaveLength(1);
  });

  it("stops after the limit when the stream opens and sends nothing", async () => {
    const call = start();
    call.open();
    await wait(MODEL_SILENCE_LIMIT_MS);
    expect(call.ended()).toMatchObject(SILENT);
    expect(call.cancelled()).toBe(true);
  });

  it("stops when the parts end before the reply does, with one report that has the tokens and the times", async () => {
    const call = start();
    call.open();
    await wait(2_000);
    call.put(sse(firstPart(600)), THOUGHT);
    await wait(MODEL_SILENCE_LIMIT_MS - 1);
    expect(call.ended()).toBeUndefined();
    await wait(1);
    expect(call.ended()).toMatchObject(SILENT);
    expect(call.cancelled()).toBe(true);
    expect(call.reports).toEqual([{ report: expect.objectContaining({ outcome: "unavailable", promptTokens: 600, durationMs: 2_000 + MODEL_SILENCE_LIMIT_MS }), times: { firstChunkMs: 2_000, longestGapMs: MODEL_SILENCE_LIMIT_MS } }]);
    expect((call.ended() as Error).message).toBe("The model gave no sign for 2 minutes, so Assist stopped the call.");
  });

  it("does not count a line that the platform sends to keep the connection open", async () => {
    const call = start();
    call.open();
    call.put(THOUGHT);
    for (let time = 0; time < MODEL_SILENCE_LIMIT_MS; time += 15_000) {
      call.put(": keep-alive\n\n", "\n");
      await wait(15_000);
    }
    expect(call.ended()).toMatchObject(SILENT);
  });

  it("applies to a page read, with the vision model", async () => {
    const call = start(undefined, readPageRequest("data:image/png;base64,iVBORw0KGgo=", []));
    call.open();
    await wait(MODEL_SILENCE_LIMIT_MS);
    expect(call.ended()).toMatchObject(SILENT);
  });

  it("stops at once when the person stops it, and it is then not a silence", async () => {
    const stop = new AbortController();
    const call = start(stop.signal);
    call.open();
    call.put(THOUGHT);
    await wait(MODEL_SILENCE_LIMIT_MS / 2);
    stop.abort();
    await wait(0);
    expect(call.ended()).toBeInstanceOf(ModelStopped);
    await wait(2 * MODEL_SILENCE_LIMIT_MS);
    expect(call.reports).toMatchObject([{ report: { outcome: "stopped" }, times: { firstChunkMs: 0, longestGapMs: MODEL_SILENCE_LIMIT_MS / 2 } }]);
  });
});

describe("a model call that sends parts", () => {
  it.each([["reasoning", THOUGHT], ["text", sse(textPart(" "))]])("never stops while %s comes, whatever its total time is", async (_, part) => {
    const call = start();
    call.open();
    for (let n = 0; n < 60; n += 1) {
      call.put(part);
      await wait(MODEL_SILENCE_LIMIT_MS - 1);
    }
    expect(call.ended()).toBeUndefined();
    call.put(...END);
    await wait(0);
    expect(call.ended()).toMatchObject({ value: JSON.parse(VALUE) });
    expect(call.reports).toMatchObject([{ report: { outcome: "ok" }, times: { firstChunkMs: 0, longestGapMs: MODEL_SILENCE_LIMIT_MS - 1 } }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts a part that comes in two pieces", async () => {
    const call = start();
    call.open();
    call.put(THOUGHT.slice(0, 20));
    await wait(MODEL_SILENCE_LIMIT_MS - 1);
    call.put(THOUGHT.slice(20));
    await wait(MODEL_SILENCE_LIMIT_MS - 1);
    expect(call.ended()).toBeUndefined();
  });

  it("gives the times of a call that the platform breaks, and leaves no timer", async () => {
    const call = start();
    await wait(300);
    call.refuse(new Error("Synthetic"));
    await wait(0);
    expect(call.ended()).toMatchObject({ kind: "failed" });
    expect(call.ended()).not.toHaveProperty("silent");
    expect(call.reports).toMatchObject([{ report: { outcome: "failed" }, times: { firstChunkMs: null, longestGapMs: null } }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the times out of the report, because the usage event has a fixed list of fields", async () => {
    const reports: object[] = [];
    await workersAiModel({ AI: new FakeAi([{ reply: { choices: [{ message: { content: VALUE } }] } }]), AI_MODEL: "m" }, Date.now, (report) => reports.push(report)).run(findPersonalRequest("Jane"));
    expect(Object.keys(reports[0]!)).not.toEqual(expect.arrayContaining(["firstChunkMs"]));
  });
});
