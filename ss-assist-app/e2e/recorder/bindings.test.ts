import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, fakeStream, firstPart, sse, SSE_DONE, textPart, totalParts } from "../../test/fake-ai";
import { MODEL_SILENCE_LIMIT_MS, workersAiModel } from "../../src/worker/model";
import { recordingAi, replayingAi, type RecorderFetch } from "./bindings";
import { callKey } from "./key";
import { startRecorder, type Recorder } from "./server";
import { extractFactsBody, modelCallOf } from "./sample-requests";

// The record binding and the replay binding of the e2e Worker (slice 5 Task 28). The record binding calls the real
// env.AI, posts the call to the recorder, and gives the same reply. The replay binding asks the recorder and
// never calls the real env.AI. The real env.AI is a FakeAi. The recorder listens on loopback only.

const folders: string[] = [];
const recorders: Recorder[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-bindings-"));
  folders.push(path);
  return path;
}

async function started(options: Parameters<typeof startRecorder>[0]): Promise<Recorder> {
  const recorder = await startRecorder(options);
  recorders.push(recorder);
  return recorder;
}

describe("recordingAi", () => {
  it("returns the real reply unchanged, and records the call", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const reply = choicesReply('{"facts":[]}');
    const real = new FakeAi([{ whole: reply }]);

    const result = await recordingAi(real, new URL(recorder.url)).run(call.model, call.inputs);

    expect(result).toBe(reply);
    expect(real.calls).toEqual([{ model: call.model, inputs: call.inputs }]);
    const names = readdirSync(out);
    expect(names).toHaveLength(1);
    const file = JSON.parse(readFileSync(join(out, names[0]!), "utf8")) as Record<string, unknown>;
    expect(file).toMatchObject({ key: await callKey(call), request: call, reply });
  });

  it("records nothing when the real call fails, and gives the error of the real call", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const failure = Object.assign(new Error("synthetic platform error"), { status: 429 });
    await expect(recordingAi(new FakeAi([{ error: failure }]), new URL(recorder.url)).run(call.model, call.inputs)).rejects.toBe(failure);
    expect(readdirSync(out)).toEqual([]);
  });

  it("refuses each call when the Worker has no AI binding", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await expect(recordingAi(undefined, new URL(recorder.url)).run(call.model, call.inputs)).rejects.toThrow(/AI binding/);
  });
});

// Slice 11 Task 36: each call streams. The bytes of a real stream and of its recording must be the same.
describe("a streamed reply", () => {
  const chunks = [sse(firstPart(600)), sse(textPart('{"facts":[],"note":"\u00a35"}', "stop")), ...totalParts(600, 6).map(sse), SSE_DONE];

  it("gives the same bytes when it records and when it replays", async () => {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect(call.inputs.stream).toBe(true);
    const recorded = await recordingAi(new FakeAi([{ reply: fakeStream(chunks).stream }]), new URL(recorder.url)).run(call.model, call.inputs);
    expect(await new Response(recorded as ReadableStream).text()).toBe(chunks.join(""));
    await recorder.stop();

    const replay = await started({ mode: "replay", recordingsDirs: [out], port: 0 });
    expect(await new Response((await replayingAi(new URL(replay.url)).run(call.model, call.inputs)) as ReadableStream).text()).toBe(chunks.join(""));
  });

  it("counts a stream that broke as a failed call, with no recording", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const given = await recordingAi(new FakeAi([{ reply: fakeStream(chunks.slice(0, 2)).stream }]), new URL(recorder.url)).run(call.model, call.inputs);
    await expect(new Response(given as ReadableStream).text()).rejects.toThrow(/before its end mark/);
    expect(recorder.status()).toMatchObject({ attempts: 1, recorded: 0, failed: 1 });
    expect(readdirSync(out)).toEqual([]);
  });
});

// The live run 3 of 2026-12-30: the binding read the whole stream before it gave a chunk. So the adapter saw silence for
// 120 s and stopped the call, and the call had no end at the recorder.
describe("recordingAi and a stream in progress", () => {
  const head = [sse(firstPart(600)), sse(textPart('{"facts":[]}', "stop")), ...totalParts(600, 6).map(sse)];
  const whole = head.join("") + SSE_DONE;
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

  // A recorder with no server. It lists each post, and gate can hold the answer of a path.
  function fakeRecorder({ refuse = "", gate = {} }: { refuse?: string; gate?: Record<string, Promise<void>> } = {}) {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    const fetcher: RecorderFetch = async (url, init) => {
      const path = new URL(url).pathname;
      posts.push({ path, body: JSON.parse(init.body) as Record<string, unknown> });
      await gate[path];
      const status = path === refuse ? 409 : 200;
      return { ok: status === 200, status, json: async () => ({ generation: 1 }) };
    };
    return { fetcher, posts, paths: () => posts.map(({ path }) => path) };
  }

  const RECORDER = new URL("http://127.0.0.1:1");

  async function open(stream: ReadableStream, fetcher: RecorderFetch, keep?: (work: Promise<unknown>) => void): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const call = await modelCallOf(extractFactsBody());
    const given = await within(recordingAi(new FakeAi([{ whole: stream }]), RECORDER, fetcher, keep).run(call.model, call.inputs));
    return (given as ReadableStream<Uint8Array>).getReader();
  }

  // Fails after 1 s, so that a binding that waits does not wait for the time limit of vitest.
  function within<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("no answer in 1 s")), 1000)));
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }

  function gate(): { wait: Promise<void>; open: () => void } {
    let open = (): void => undefined;
    const wait = new Promise<void>((resolve) => (open = resolve));
    return { wait, open };
  }

  const turns = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

  it("gives each chunk at once, before the model ended", async () => {
    const { fetcher, paths } = fakeRecorder();
    const reader = await open(fakeStream(head, "wait").stream, fetcher);
    for (const chunk of head) expect((await within(reader.read())).value).toEqual(bytes(chunk));
    expect(paths()).toEqual(["/attempt"]);
  });

  it("does not make the adapter see silence in a call that is longer than its silence limit", async () => {
    // The hash of the request needs real time, so setImmediate stays real.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const { fetcher, paths } = fakeRecorder();
      const left = [...head, SSE_DONE];
      let reads = 0;
      const slow = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            reads += 1;
            await new Promise((resolve) => setTimeout(resolve, MODEL_SILENCE_LIMIT_MS / 2));
            const next = left.shift();
            if (next === undefined) controller.close();
            else controller.enqueue(bytes(next));
          },
        },
        { highWaterMark: 0 },
      );
      const model = workersAiModel({ AI: recordingAi(new FakeAi([{ whole: slow }]), RECORDER, fetcher), AI_MODEL: "@cf/synthetic/model" });
      const reply = model.run({ task: "synthetic", messages: [{ role: "user", content: "x" }] }).then(
        (value) => value,
        (error: unknown) => error,
      );
      while (reads === 0) await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(MODEL_SILENCE_LIMIT_MS * 5);
      expect(await reply).toMatchObject({ text: '{"facts":[]}' });
      expect(paths()).toEqual(["/attempt", "/record"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds the end mark back until the recorder answered", async () => {
    const answer = gate();
    const { fetcher, posts } = fakeRecorder({ gate: { "/record": answer.wait } });
    const reader = await open(fakeStream([whole]).stream, fetcher);
    expect((await within(reader.read())).value).toEqual(bytes(head.join("")));
    let ended = false;
    const last = reader.read().finally(() => (ended = true));
    await turns();
    expect(posts.at(-1)).toMatchObject({ path: "/record", body: { reply: { sse: whole } } });
    expect(ended).toBe(false);
    answer.open();
    expect((await within(last)).value).toEqual(bytes(SSE_DONE));
    expect((await within(reader.read())).done).toBe(true);
  });

  it("finds an end mark that is split over chunks at any byte, with each line end", async () => {
    const wrong: string[] = [];
    for (const mark of [SSE_DONE, "data:[DONE]\r\n\r\n", "data: [DONE]"]) {
      const text = head.join("") + mark;
      for (let at = head.join("").length; at <= text.length; at += 1) {
        const { fetcher, posts } = fakeRecorder();
        const reader = await open(fakeStream([text.slice(0, at), text.slice(at)].filter((part) => part !== "")).stream, fetcher);
        const decoder = new TextDecoder();
        let seen = "";
        let early = "";
        for (;;) {
          const { done, value } = await within(reader.read());
          if (done) break;
          seen += decoder.decode(value, { stream: true });
          if (!posts.some(({ path }) => path === "/record")) early = seen;
        }
        const sent = posts.filter(({ path }) => path === "/record").map(({ body }) => body.reply);
        if (seen !== text || early !== head.join("") || JSON.stringify(sent) !== JSON.stringify([{ sse: text }])) wrong.push(`${JSON.stringify(mark)} split at ${at - head.join("").length}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("does not take a text, a comment, or a line of a longer event for the end mark", async () => {
    const chunks = [": [DONE]\n\n", ": data: [DONE]\n\n", sse(textPart("data: [DONE]\n\ndata: [DONE]")), "data: [DONE]\ndata: more\n\n", "data: x\ndata: [DONE]\n\n", ": last\n\n"];
    const { fetcher, paths } = fakeRecorder();
    const reader = await open(fakeStream(chunks, "wait").stream, fetcher);
    let seen = "";
    while (seen.length < chunks.join("").length) seen += new TextDecoder().decode((await within(reader.read())).value);
    expect(seen).toBe(chunks.join(""));
    expect(paths()).toEqual(["/attempt"]);
  });

  it("does not wait for the close of the real stream after the end mark, and closes it", async () => {
    const { fetcher, paths } = fakeRecorder();
    const real = fakeStream([whole], "wait");
    const reader = await open(real.stream, fetcher);
    let seen = "";
    for (let next = await within(reader.read()); !next.done; next = await within(reader.read())) seen += new TextDecoder().decode(next.value);
    expect(seen).toBe(whole);
    expect(real.cancelled()).toBe(true);
    expect(paths()).toEqual(["/attempt", "/record"]);
  });

  it("gives an error, not the end mark, when the recorder refuses the recording", async () => {
    const { fetcher, paths } = fakeRecorder({ refuse: "/record" });
    const reader = await open(fakeStream([whole]).stream, fetcher);
    await within(reader.read());
    await expect(within(reader.read())).rejects.toThrow(/refused the recording/);
    expect(paths()).toEqual(["/attempt", "/record", "/failed"]);
  });

  it("records nothing for a complete stream that the adapter refuses, and still gives each byte", async () => {
    const synthetic: [string, RegExp][] = [
      [sse(textPart('{"facts":[', "length")), /output limit/],
      [sse(textPart('{"facts":[]}')), /no finish reason/],
      [sse(textPart("", "stop")), /no usable answer/],
      [sse({ error: { message: "synthetic" } }), /part that the reader refuses/],
    ];
    for (const [parts, reason] of synthetic) {
      const { fetcher, posts, paths } = fakeRecorder();
      const reader = await open(fakeStream([parts, SSE_DONE]).stream, fetcher);
      let seen = "";
      for (let next = await within(reader.read()); !next.done; next = await within(reader.read())) seen += new TextDecoder().decode(next.value);
      expect(seen).toBe(parts + SSE_DONE);
      expect(paths()).toEqual(["/attempt", "/failed"]);
      expect(posts.at(-1)?.body.error).toMatch(reason);
    }
  });

  it("gives the adapter its own error for a reply that stopped at the limit", async () => {
    const { fetcher, paths } = fakeRecorder();
    const stream = fakeStream([sse(textPart("cut", "length")), SSE_DONE]).stream;
    const model = workersAiModel({ AI: recordingAi(new FakeAi([{ whole: stream }]), RECORDER, fetcher), AI_MODEL: "@cf/synthetic/model" });
    await expect(model.run({ task: "synthetic", messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ kind: "bad-reply" });
    expect(paths()).toEqual(["/attempt", "/failed"]);
  });

  it("gives the error of the stream unchanged, and counts one failed call", async () => {
    const failure = Object.assign(new Error("synthetic stream error"), { status: 503 });
    const { fetcher, posts, paths } = fakeRecorder();
    const reader = await open(fakeStream([head[0]!], { error: failure }).stream, fetcher);
    await within(reader.read());
    await expect(within(reader.read())).rejects.toBe(failure);
    expect(paths()).toEqual(["/attempt", "/failed"]);
    expect(posts.at(-1)?.body).toMatchObject({ generation: 1, error: "Error (status 503): synthetic stream error" });
  });

  it("counts one failed call when the adapter cancels, also during a read, and cancels the real stream", async () => {
    for (const reads of [0, 1, 2]) {
      const { fetcher, posts, paths } = fakeRecorder();
      const real = fakeStream([head[0]!], "wait");
      const reader = await open(real.stream, fetcher);
      const pending = Array.from({ length: reads }, () => reader.read());
      if (reads > 0) await within(pending[0]!);
      await within(reader.cancel());
      await turns();
      expect(real.cancelled()).toBe(true);
      expect(paths()).toEqual(["/attempt", "/failed"]);
      expect(posts.at(-1)?.body.error).toMatch(/cancelled/);
    }
  });

  it("counts the call one time when the adapter cancels while the recorder writes", async () => {
    for (const refuse of ["", "/record"]) {
      const answer = gate();
      const { fetcher, paths } = fakeRecorder({ refuse, gate: { "/record": answer.wait } });
      const reader = await open(fakeStream([whole]).stream, fetcher);
      await within(reader.read());
      const last = reader.read();
      await turns();
      await within(reader.cancel());
      answer.open();
      expect((await within(last)).done).toBe(true);
      await turns();
      expect(paths()).toEqual(["/attempt", "/record", ...(refuse === "" ? [] : ["/failed"])]);
    }
  });

  it("keeps the Worker alive until the call has its end at the recorder", async () => {
    const answer = gate();
    const { fetcher, paths } = fakeRecorder({ gate: { "/failed": answer.wait } });
    const kept: Promise<unknown>[] = [];
    const reader = await open(fakeStream([], "wait").stream, fetcher, (work) => kept.push(work));
    expect(kept).toHaveLength(1);
    let ended = false;
    void kept[0]!.then(() => (ended = true));
    void reader.cancel();
    await turns();
    expect(paths()).toEqual(["/attempt", "/failed"]);
    expect(ended).toBe(false);
    answer.open();
    await within(kept[0]!);
    expect(ended).toBe(true);
  });

  it("does not keep the Worker alive after a recorded call, a failed call, or a refused count", async () => {
    const call = await modelCallOf(extractFactsBody());
    const kept: Promise<unknown>[] = [];
    const run = (step: ConstructorParameters<typeof FakeAi>[0][number], refuse = ""): Promise<unknown> =>
      recordingAi(new FakeAi([step]), RECORDER, fakeRecorder({ refuse }).fetcher, (work) => kept.push(work))
        .run(call.model, call.inputs)
        .catch(() => undefined);
    await run({ whole: { answers: {} } });
    await run({ error: new Error("synthetic") });
    await run({ whole: {} }, "/attempt");
    await new Response((await run({ whole: fakeStream([whole]).stream })) as ReadableStream).text();
    expect(kept).toHaveLength(4);
    await within(Promise.all(kept));
  });
});

describe("replayingAi", () => {
  async function recordedFolder(reply: unknown): Promise<string> {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await recordingAi(new FakeAi([{ whole: reply }]), new URL(recorder.url)).run(call.model, call.inputs);
    await recorder.stop();
    return out;
  }

  it("returns the recorded raw reply", async () => {
    const reply = choicesReply('{"facts":[]}');
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder(reply)], port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect(await replayingAi(new URL(recorder.url)).run(call.model, call.inputs)).toEqual(reply);
  });

  it("throws a stale recording error that names the changed part on a miss", async () => {
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder(choicesReply('{"facts":[]}'))], port: 0 });
    const call = await modelCallOf(extractFactsBody("A changed synthetic submission."));
    await expect(replayingAi(new URL(recorder.url)).run(call.model, call.inputs)).rejects.toThrow(/^stale recording: .*the transcript/);
  });
});

// The live tier (slice 5 Task 29): the record binding counts each call before the real call, so a run can see a call
// that failed and recorded nothing.
describe("recordingAi and the call counts", () => {
  it("counts a call that it recorded", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const reply = await recordingAi(new FakeAi([{ reply: choicesReply('{"facts":[]}') }]), new URL(recorder.url)).run(call.model, call.inputs);
    await new Response(reply as ReadableStream).text();
    expect(recorder.status()).toEqual({ attempts: 1, recorded: 1, failed: 0, stray: 0, failures: [] });
  });

  it("counts a failed real call as started and failed, with no recording", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const failure = Object.assign(new Error("synthetic platform error"), { status: 503 });
    await expect(recordingAi(new FakeAi([{ error: failure }]), new URL(recorder.url)).run(call.model, call.inputs)).rejects.toBe(failure);
    expect(recorder.status()).toEqual({ attempts: 1, recorded: 0, failed: 1, stray: 0, failures: ["Error (status 503): synthetic platform error"] });
    expect(readdirSync(out)).toEqual([]);
  });

  it("does not call the model when the recorder refuses the count", async () => {
    const recorder = await started({ mode: "replay", recordingsDirs: [folder()], port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const real = new FakeAi([{ reply: choicesReply('{"facts":[]}') }]);
    await expect(recordingAi(real, new URL(recorder.url)).run(call.model, call.inputs)).rejects.toThrow(/recorder refused/);
    expect(real.calls).toEqual([]);
  });
});

// Review R1 of Task 29: a call of run n that ends after the reset of run n+1 is a stray. Its recording does not go into
// the folder of run n+1, and it does not count as a recorded call of run n+1.
describe("recordingAi and a call that ends after the next reset", () => {
  function deferred(): { ai: { run: (model: string, inputs: Record<string, unknown>) => Promise<unknown> }; started: Promise<void>; settle: (outcome: { reply: unknown } | { error: unknown }) => void } {
    let settle: (outcome: { reply: unknown } | { error: unknown }) => void = () => {};
    let begin: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      begin = resolve;
    });
    const ai = {
      run: () =>
        new Promise<unknown>((resolve, reject) => {
          settle = (outcome) => ("reply" in outcome ? resolve(outcome.reply) : reject(outcome.error));
          begin();
        }),
    };
    return { ai, started, settle: (outcome) => settle(outcome) };
  }

  async function reset(recorder: Recorder, run: number): Promise<void> {
    await fetch(`${recorder.url}/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ run }) });
  }

  it("counts a late reply as a stray, and writes no file into the folder of the next run", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    await reset(recorder, 1);
    const call = await modelCallOf(extractFactsBody());
    const slow = deferred();
    const pending = recordingAi(slow.ai, new URL(recorder.url)).run(call.model, call.inputs);
    await slow.started;
    await reset(recorder, 2);
    slow.settle({ reply: choicesReply('{"facts":[]}') });
    await pending;
    expect(recorder.status()).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 1, failures: [] });
    expect(readdirSync(join(out, "run-2", "recordings"))).toEqual([]);
    expect(readdirSync(join(out, "run-1", "recordings"))).toEqual([]);
  });

  it("counts a late failure as a stray, not as a failure of the next run", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    await reset(recorder, 1);
    const call = await modelCallOf(extractFactsBody());
    const slow = deferred();
    const failure = new Error("synthetic platform error");
    const pending = recordingAi(slow.ai, new URL(recorder.url)).run(call.model, call.inputs);
    await slow.started;
    await reset(recorder, 2);
    slow.settle({ error: failure });
    await expect(pending).rejects.toBe(failure);
    expect(recorder.status()).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 1, failures: [] });
  });
});

// The first live run (2026-12-02): the binding sends a short error text with /failed, and removes anything that looks
// like a credential first.
describe("recordingAi and the error text of a failed call", () => {
  it("sends the name, the status, and the message, with no bearer token", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const failure = Object.assign(new Error("AiError: 3046: Request timeout. Authorization: Bearer synthetic-secret-value"), { status: 408 });
    await expect(recordingAi(new FakeAi([{ error: failure }]), new URL(recorder.url)).run(call.model, call.inputs)).rejects.toBe(failure);
    const [text] = recorder.status().failures;
    expect(text).toMatch(/^Error \(status 408\): AiError: 3046: Request timeout\./);
    expect(text).not.toContain("synthetic-secret-value");
  });
});
