import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeAi, choicesReply } from "../test/fake-ai";
import { aiModeOf, chooseAi } from "./ai-mode";
import { NO_RECORDING } from "./refusing-ai";
import { recordingAi } from "./recorder/bindings";
import { startRecorder, type Recorder } from "./recorder/server";
import { extractFactsBody, modelCallOf } from "./recorder/sample-requests";

// The choice of the env.AI binding of the e2e Worker (slice 5 Task 28). The Worker vars E2E_AI_MODE and
// E2E_RECORDER_URL choose it. A missing or unknown mode, or a recorder URL that is not http on 127.0.0.1, gives the
// refusing binding.

const folders: string[] = [];
const recorders: Recorder[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-ai-mode-"));
  folders.push(path);
  return path;
}

describe("aiModeOf", () => {
  it("gives refuse for a missing or unknown mode", () => {
    expect(aiModeOf({})).toEqual({ mode: "refuse" });
    expect(aiModeOf({ E2E_AI_MODE: "live" })).toEqual({ mode: "refuse", reason: "unknown-mode" });
    expect(aiModeOf({ E2E_AI_MODE: "REPLAY", E2E_RECORDER_URL: "http://127.0.0.1:8792" })).toEqual({ mode: "refuse", reason: "unknown-mode" });
    expect(aiModeOf({ E2E_AI_MODE: "refuse" })).toEqual({ mode: "refuse" });
  });

  it("gives record or replay with a recorder URL on 127.0.0.1", () => {
    expect(aiModeOf({ E2E_AI_MODE: "record", E2E_RECORDER_URL: "http://127.0.0.1:8792" })).toEqual({ mode: "record", recorder: "http://127.0.0.1:8792" });
    expect(aiModeOf({ E2E_AI_MODE: "replay", E2E_RECORDER_URL: "http://127.0.0.1:8792/" })).toEqual({ mode: "replay", recorder: "http://127.0.0.1:8792" });
  });

  it("refuses a recorder URL that is missing, not http, or not on 127.0.0.1", () => {
    const refused = { mode: "refuse", reason: "recorder-url-refused" };
    for (const url of [undefined, "", "not a url", "https://127.0.0.1:8792", "http://localhost:8792", "http://10.0.0.5:8792", "http://example.com:8792", "http://user:pass@127.0.0.1:8792", "http://127.0.0.1.example.com:8792"]) {
      expect(aiModeOf({ E2E_AI_MODE: "replay", E2E_RECORDER_URL: url })).toEqual(refused);
      expect(aiModeOf({ E2E_AI_MODE: "record", E2E_RECORDER_URL: url })).toEqual(refused);
    }
  });
});

describe("chooseAi", () => {
  it("gives the refusing binding for a missing mode", async () => {
    const real = new FakeAi([{ reply: choicesReply("{}") }]);
    await expect(chooseAi({ AI: real }).run("@cf/synthetic/model", {})).rejects.toThrow(NO_RECORDING);
    expect(real.calls).toEqual([]);
  });

  it("gives the refusing binding for a recorder URL that is not loopback, and never calls the real binding", async () => {
    const real = new FakeAi([{ reply: choicesReply("{}") }]);
    await expect(chooseAi({ AI: real, E2E_AI_MODE: "record", E2E_RECORDER_URL: "http://10.0.0.5:8792" }).run("@cf/synthetic/model", {})).rejects.toThrow(NO_RECORDING);
    expect(real.calls).toEqual([]);
  });

  it("in record mode gives the binding the waitUntil of the Worker", async () => {
    const recorder = await startRecorder({ mode: "record", outDir: folder(), port: 0 });
    recorders.push(recorder);
    const kept: Promise<unknown>[] = [];
    const binding = chooseAi({ AI: new FakeAi([{ whole: { answers: {} } }]), E2E_AI_MODE: "record", E2E_RECORDER_URL: recorder.url }, undefined, (work) => kept.push(work));
    await binding.run("@cf/synthetic/model", {});
    expect(kept).toHaveLength(1);
    await Promise.all(kept);
    expect(recorder.status()).toMatchObject({ attempts: 1, recorded: 1, failed: 0 });
  });

  it("in replay mode returns the recorded reply and never calls the real binding", async () => {
    const out = folder();
    const reply = choicesReply('{"facts":[]}');
    const call = await modelCallOf(extractFactsBody());
    const writer = await startRecorder({ mode: "record", outDir: out, port: 0 });
    await recordingAi(new FakeAi([{ whole: reply }]), new URL(writer.url)).run(call.model, call.inputs);
    await writer.stop();
    const recorder = await startRecorder({ mode: "replay", recordingsDirs: [out], port: 0 });
    recorders.push(recorder);

    const real = new FakeAi([]);
    const binding = chooseAi({ AI: real, E2E_AI_MODE: "replay", E2E_RECORDER_URL: recorder.url });
    expect(await binding.run(call.model, call.inputs)).toEqual(reply);
    expect(real.calls).toEqual([]);
  });
});
