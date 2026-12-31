import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { docxData, markdownReply, syntheticDocx, SYNTHETIC_LINE } from "../../test/convert-fixtures";
import { FakeAi } from "../../test/fake-ai";
import { CONVERT_MIME } from "../../src/domain/ingest/submission";
import type { AiBinding } from "../../src/worker/model";
import { convert } from "../../src/worker/routes/convert";
import { recordingAi, replayingAi } from "./bindings";
import { startRecorder, type Recorder } from "./server";

// The conversion of a Word submission in the recorder (slice 5 Task 31). The real convert route runs over the record
// binding and the replay binding, so its call of env.AI.toMarkdown() is the call of production. Synthetic files only.

const folders: string[] = [];
const recorders: Recorder[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-convert-"));
  folders.push(path);
  return path;
}

async function started(options: Parameters<typeof startRecorder>[0]): Promise<Recorder> {
  const recorder = await startRecorder(options);
  recorders.push(recorder);
  return recorder;
}

function convertWith(ai: AiBinding, bytes: Uint8Array<ArrayBuffer>) {
  const url = "http://localhost:5173/apps/assist/api/convert";
  const request = new Request(url, { method: "POST", body: bytes, headers: { origin: "http://localhost:5174", "content-type": CONVERT_MIME.docx } });
  return convert(request, { DEPLOYMENT_ENV: "dev", AI: ai }, "local");
}

// One file for all tests: a zip file holds its time, so a second build can have other bytes.
const WORD = syntheticDocx();
const word = (): Uint8Array<ArrayBuffer> => new Uint8Array(WORD);
const converting = (reply: unknown): AiBinding => ({ run: new FakeAi([]).run, toMarkdown: async () => reply });

describe("the conversion of a Word submission", () => {
  it("is recorded with a hash of the file, and never with its bytes", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const result = await convertWith(recordingAi(converting(markdownReply(docxData(SYNTHETIC_LINE))), new URL(recorder.url)), word());
    expect(result.status).toBe(200);
    expect(recorder.status()).toMatchObject({ attempts: 1, recorded: 1, failed: 0 });
    const names = readdirSync(out);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^convert-file-/);
    const file = JSON.parse(readFileSync(join(out, names[0]!), "utf8")) as { request: { inputs: Record<string, unknown> } };
    expect(Object.keys(file.request.inputs).sort()).toEqual(["bytes", "name", "sha256", "type"]);
    expect(file.request.inputs).toMatchObject({ name: "submission.docx", type: CONVERT_MIME.docx, bytes: word().byteLength });
  });

  it("gives the same text in the replay, with no real call", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const live = await convertWith(recordingAi(converting(markdownReply(docxData(SYNTHETIC_LINE))), new URL(recorder.url)), word());
    expect(live.status).toBe(200);
    const player = await started({ mode: "replay", recordingsDirs: [out], port: 0 });
    expect(await convertWith(replayingAi(new URL(player.url)), word())).toEqual(live);
    expect(player.misses()).toEqual([]);
  });

  it("gives a stale report that names the file when the file changed", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    await convertWith(recordingAi(converting(markdownReply(docxData(SYNTHETIC_LINE))), new URL(recorder.url)), word());
    const player = await started({ mode: "replay", recordingsDirs: [out], port: 0 });
    const other = new Uint8Array([...word(), 0]);
    expect((await convertWith(replayingAi(new URL(player.url)), other)).status).toBe(502);
    expect(player.misses().join()).toMatch(/^stale recording: .*this convert-file call.*the changed parts are: the submission file\.$/);
  });

  it("counts a failed conversion, and records nothing", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const failing: AiBinding = { run: new FakeAi([]).run, toMarkdown: () => Promise.reject(new Error("synthetic platform error")) };
    expect((await convertWith(recordingAi(failing, new URL(recorder.url)), word())).status).toBe(502);
    expect(recorder.status()).toMatchObject({ attempts: 1, recorded: 0, failed: 1, failures: [expect.stringContaining("synthetic platform error")] });
    expect(readdirSync(out)).toEqual([]);
  });
});
