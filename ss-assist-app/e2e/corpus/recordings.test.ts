import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { extractFactsFixedPart } from "../../src/worker/prompts/extract-facts";
import { replayingAi } from "../recorder/bindings";
import { requestHash, type ModelCall } from "../recorder/key";
import { startRecorder, type Recorder } from "../recorder/server";

// The committed recordings of the synthetic corpus (slice 5 Task 30). pnpm e2e:live <entry-id> --update-recordings
// copies them from a live run whose signature matches the baseline. These tests check, offline:
// - each file is a recording of version 1 whose request still gives its stored hash, with no header, token, or account;
// - the extract-facts recording holds the system prompt of today's code and the reviewed transcript, so the replay of
//   pnpm e2e matches the code of this commit;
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

const recorders: Recorder[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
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
    const original = extract.file.request;
    await expect(ai.run(original.model, original.inputs)).resolves.toEqual(extract.file.reply);
  });
});
