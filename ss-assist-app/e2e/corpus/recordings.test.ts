import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { extractFactsFixedPart } from "../../src/worker/prompts/extract-facts";
import { mapSubmissionFixedPart } from "../../src/worker/prompts/map-submission";
import { readPageMessages } from "../../src/worker/prompts/read-page";
import { sse, SSE_DONE, textPart } from "../../test/fake-ai";
import { replayingAi } from "../recorder/bindings";
import { requestHash, type ModelCall } from "../recorder/key";
import { startRecorder, type Recorder } from "../recorder/server";

// The committed recordings of the synthetic corpus (slice 5 Task 30). pnpm e2e:live <entry-id> --update-recordings
// copies them from a live run whose signature matches the baseline. These tests check, offline:
// - each file is a recording of version 1 whose request still gives its stored hash, with no header, token, or account;
// - the recordings hold the system prompts of this commit, and the extract-facts and map-submission recordings hold the
//   reviewed transcript. The tests do not compare the settings (model, schema, effort, and other fields). So a recording can
//   pass here and still be stale in pnpm e2e;
// - a change to one rule of the extract-facts prompt gives "stale recording" and names the system prompt (spec success
//   criterion 3).

const corpusDir = dirname(fileURLToPath(import.meta.url));
const entries = readdirSync(corpusDir, { withFileTypes: true })
  .filter((item) => item.isDirectory() && existsSync(join(corpusDir, item.name, "recordings")))
  .map((item) => item.name)
  .sort();

type RecordingFile = { version: number; key: { kind: string; hash: string; id: string }; parts: Record<string, string>; sequence: number; request: ModelCall; reply: unknown };

function recordingsOf(entryId: string): { name: string; file: RecordingFile; text: string }[] {
  const dir = join(corpusDir, entryId, "recordings");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const text = readFileSync(join(dir, name), "utf8");
      return { name, file: JSON.parse(text) as RecordingFile, text };
    });
}

type Message = { role: string; content: unknown };

function messagesOf(call: ModelCall): Message[] {
  return call.inputs.messages as Message[];
}

// The replay of the call of a recording gives the reply of the recording. For a stream recording, the text of the stream
// is the recorded text.
async function expectReplay(recorder: Recorder, { request, reply }: RecordingFile): Promise<void> {
  const given = await replayingAi(new URL(recorder.url)).run(request.model, request.inputs);
  expect(given instanceof ReadableStream ? { sse: await new Response(given).text() } : given).toEqual(reply);
}

const recorders: Recorder[] = [];
const folders: string[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("the recordings of the synthetic corpus", () => {
  it("include the presentation entry", () => {
    expect(entries).toContain("presentation");
  });

  for (const entryId of entries) {
    it(`${entryId}: each file is a recording of version 1 whose request gives its stored hash`, async () => {
      const recordings = recordingsOf(entryId);
      expect(recordings.length).toBeGreaterThan(0);
      for (const { name, file } of recordings) {
        expect(file.version, name).toBe(1);
        expect(Object.keys(file).sort(), name).toEqual(["key", "parts", "reply", "request", "sequence", "version"]);
        expect(Object.keys(file.request).sort(), name).toEqual(["inputs", "model"]);
        expect(await requestHash(file.request), name).toBe(file.key.hash);
      }
    });

    it(`${entryId}: no recording holds a header, a credential, or a Cloudflare account id`, () => {
      for (const { name, text } of recordingsOf(entryId)) {
        expect(text, name).not.toMatch(/authorization|bearer|cookie|set-cookie|cf-access|x-auth|api[_-]?key|secret/i);
        expect(text, name).not.toMatch(/\b[0-9a-f]{32}\b/);
      }
    });

    it(`${entryId}: the extract-facts recording holds the prompt of this commit and the reviewed transcript`, () => {
      const extract = recordingsOf(entryId).filter(({ file }) => file.key.kind === "extract-facts");
      expect(extract).toHaveLength(1);
      const [system, user] = messagesOf(extract[0]!.file.request);
      expect(system?.content === extractFactsFixedPart(), "the system prompt of the recording differs from extractFactsFixedPart()").toBe(true);
      const transcript = readFileSync(join(corpusDir, entryId, "transcript.txt"), "utf8");
      expect(user?.content === `The submission:\n${transcript}`, "the submission of the recording differs from transcript.txt").toBe(true);
    });

    // A stale prompt of another call kind also fails pnpm test, not only pnpm e2e (review R1).
    it(`${entryId}: each map-submission recording holds the prompt of this commit and the reviewed transcript`, () => {
      const transcript = readFileSync(join(corpusDir, entryId, "transcript.txt"), "utf8");
      for (const { name, file } of recordingsOf(entryId).filter(({ file }) => file.key.kind === "map-submission")) {
        const [system, user] = messagesOf(file.request);
        expect(system?.content === mapSubmissionFixedPart(), `the system prompt of ${name} differs from mapSubmissionFixedPart()`).toBe(true);
        expect(String(user?.content).includes(`\n\nThe submission:\n${transcript}\n\nThe context:\n`), `the submission of ${name} differs from transcript.txt`).toBe(true);
      }
    });

    it(`${entryId}: each read-page recording holds the system prompt of this commit`, () => {
      const system = readPageMessages("data:image/png;base64,iVBORw0KGgo=", [])[0].content;
      for (const { name, file } of recordingsOf(entryId).filter(({ file }) => file.key.kind === "read-page")) {
        expect(messagesOf(file.request)[0]?.content === system, `the system prompt of ${name} differs from the read-page prompt`).toBe(true);
      }
    });
  }
});

describe("a change to one rule of the extract-facts prompt", () => {
  it("gives a stale recording at the replay, and the report names the system prompt", async () => {
    const recordingsDir = join(corpusDir, "presentation", "recordings");
    const recorder = await startRecorder({ mode: "replay", recordingsDirs: [recordingsDir], port: 0 });
    recorders.push(recorder);
    const extract = recordingsOf("presentation").find(({ file }) => file.key.kind === "extract-facts");
    if (extract === undefined) throw new Error("presentation has no extract-facts recording.");
    const call = structuredClone(extract.file.request);
    const system = messagesOf(call)[0]!;
    const rule = "9. Do not invent a fact. Each fact comes from the submission.";
    expect(String(system.content)).toContain(rule);
    system.content = String(system.content).replace(rule, "9. Do not invent a fact. Each fact comes from the submission text.");

    const ai = replayingAi(new URL(recorder.url));
    await expect(ai.run(call.model, call.inputs)).rejects.toThrow(/^stale recording: .*extract-facts.*changed parts are: the system prompt\.$/);
    expect(recorder.misses()).toHaveLength(1);
    expect(recorder.misses()[0]).not.toContain("the transcript");

    // The same call with the prompt of the recording gets the recorded reply.
    await expectReplay(recorder, extract.file);
  });

  // A recording of a call that streams holds { sse }, and the replay gives a stream.
  it("does not stop the replay of the recorded prompt, also for a stream recording", async () => {
    const extract = recordingsOf("presentation").find(({ file }) => file.key.kind === "extract-facts");
    if (extract === undefined) throw new Error("presentation has no extract-facts recording.");
    const file: RecordingFile = { ...extract.file, reply: { sse: sse(textPart('{"facts":[],"note":"\u00a35"}', "stop")) + SSE_DONE } };
    const recordingsDir = mkdtempSync(join(tmpdir(), "assist-corpus-"));
    folders.push(recordingsDir);
    writeFileSync(join(recordingsDir, extract.name), JSON.stringify(file));
    const recorder = await startRecorder({ mode: "replay", recordingsDirs: [recordingsDir], port: 0 });
    recorders.push(recorder);
    await expectReplay(recorder, file);
  });
});
