import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeAi, choicesReply, fakeStream, firstPart, sse, SSE_DONE, textPart, totalParts } from "../../test/fake-ai";
import { recordingAi, replayingAi } from "./bindings";
import { callKey } from "./key";
import { startRecorder, type Recorder } from "./server";
import { extractFactsBody, modelCallOf } from "./sample-requests";

// The record binding and the replay binding of the e2e Worker (slice 5 Task 28). The record binding calls the real
// env.AI, posts the call to the recorder, and returns the raw reply unchanged. The replay binding asks the recorder and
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
    await recorder.stop();
    expect(await new Response(recorded as ReadableStream).text()).toBe(chunks.join(""));

    const replay = await started({ mode: "replay", recordingsDirs: [out], port: 0 });
    expect(await new Response((await replayingAi(new URL(replay.url)).run(call.model, call.inputs)) as ReadableStream).text()).toBe(chunks.join(""));
  });

  it("counts a stream that broke as a failed call, with no recording", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await expect(recordingAi(new FakeAi([{ reply: fakeStream(chunks.slice(0, 2)).stream }]), new URL(recorder.url)).run(call.model, call.inputs)).rejects.toThrow(/before its end mark/);
    expect(recorder.status()).toMatchObject({ attempts: 1, recorded: 0, failed: 1 });
    expect(readdirSync(out)).toEqual([]);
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
    await recordingAi(new FakeAi([{ reply: choicesReply('{"facts":[]}') }]), new URL(recorder.url)).run(call.model, call.inputs);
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
