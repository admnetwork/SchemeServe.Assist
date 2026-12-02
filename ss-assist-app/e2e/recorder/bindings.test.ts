import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeAi, choicesReply } from "../../test/fake-ai";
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
    const real = new FakeAi([{ reply }]);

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

describe("replayingAi", () => {
  async function recordedFolder(reply: unknown): Promise<string> {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await recordingAi(new FakeAi([{ reply }]), new URL(recorder.url)).run(call.model, call.inputs);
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
    expect(recorder.status()).toEqual({ attempts: 1, recorded: 1, failed: 0 });
  });

  it("counts a failed real call as started and failed, with no recording", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const failure = Object.assign(new Error("synthetic platform error"), { status: 503 });
    await expect(recordingAi(new FakeAi([{ error: failure }]), new URL(recorder.url)).run(call.model, call.inputs)).rejects.toBe(failure);
    expect(recorder.status()).toEqual({ attempts: 1, recorded: 0, failed: 1 });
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
