import { describe, expect, it } from "vitest";
import { FakeAi, platformError } from "../../test/fake-ai";
import { recording, whisperReply } from "../../test/recordings";
import { workersAiTranscriber, WHISPER, type AiBinding, type ModelCallReport } from "./model";

// Synthetic values only. The AI binding is a fake.
const REQUEST = { audio: recording("webm"), language: "en", prompt: "Insurance terms: excess." };

function clock(...times: number[]) {
  return () => (times.length > 1 ? times.shift()! : times[0]!);
}

function run(ai: AiBinding, signal?: AbortSignal) {
  const reports: ModelCallReport[] = [];
  const reply = workersAiTranscriber({ AI: ai }, clock(0, 2000), (report) => void reports.push(report)).transcribe(REQUEST, signal);
  return { reply, reports };
}

describe("workersAiTranscriber", () => {
  it("sends the audio, the language, the prompt, and the voice filter, and gives the text and the lengths", async () => {
    const ai = new FakeAi([{ reply: whisperReply(" The excess goes up. ", 60.159375, 41.2) }]);
    const { reply, reports } = run(ai);
    expect(await reply).toEqual({ end: "complete", text: "The excess goes up.", audioMs: 60159, speechMs: 41200, model: WHISPER, durationMs: 2000, unsure: false, overlapWords: null });
    expect(ai.calls).toEqual([{ model: WHISPER, inputs: { audio: REQUEST.audio, language: "en", initial_prompt: REQUEST.prompt, vad_filter: true, condition_on_previous_text: false } }]);
    // The platform gives zero tokens. A report with zero tokens would give a cost of zero.
    expect(reports).toEqual([{ model: WHISPER, task: "transcribe", outcome: "ok", durationMs: 2000, promptBytes: 24, audioMs: 60159 }]);
  });

  const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");
  // The limits come from the dictation probe (docs/model-results.md).
  it.each([
    ["a good segment", [{ avg_logprob: -0.34 }], false],
    ["one doubtful segment", [{ avg_logprob: -0.1 }, { avg_logprob: -0.56 }], true],
    ["a doubtful segment with no word", [{ avg_logprob: -1.9, text: " ..." }], false],
    ["few words in a long segment", [{ start: 26, end: 55, text: words(22) }], true],
    ["a pause in a good segment", [{ start: 0, end: 15, text: words(12) }], false],
    ["a long pause in a good segment", [{ start: 0, end: 25, text: words(22) }], false],
    ["a short segment with one word", [{ start: 0, end: 5, text: "Yes." }], false],
    ["marks of another shape", [{ avg_logprob: "low", text: 5, start: null }], false],
  ])("gives unsure for %s", async (_, segments, unsure) => {
    const { reply } = run(new FakeAi([{ reply: whisperReply(words(80), 28, 28, segments) }]));
    expect(await reply).toMatchObject({ end: "complete", unsure });
  });

  it("gives the count of the words that start in the overlap", async () => {
    const segments = [{ text: " The roof is flat.", words: [" The", " roof", " is", " flat."].map((word, at) => ({ word, start: at * 0.8, end: 0 })) }];
    expect(await run(new FakeAi([{ reply: whisperReply("The roof is flat.", 28, 28, segments) }])).reply).toMatchObject({ overlapWords: 3 });
  });

  it("gives an empty text when the text has only marks", async () => {
    expect(await run(new FakeAi([{ reply: whisperReply(" ... ...", 28) }])).reply).toMatchObject({ end: "complete", text: "", unsure: false });
  });

  it("gives an empty text for silence, which is not a bad reply", async () => {
    const { reply, reports } = run(new FakeAi([{ reply: whisperReply("", 5, 0) }]));
    expect(await reply).toMatchObject({ end: "complete", text: "", audioMs: 5000, speechMs: 0 });
    expect(reports).toMatchObject([{ outcome: "ok", audioMs: 5000 }]);
  });

  it.each([undefined, { duration: 0 }, { duration: "60" }, { duration: Number.NaN }, { duration: -1 }])("gives no length when the reply has %j", async (info) => {
    const { reply, reports } = run(new FakeAi([{ reply: { text: "Hello", transcription_info: info } }]));
    const read = await reply;
    expect(read).toMatchObject({ end: "complete", text: "Hello" });
    expect(read).not.toHaveProperty("audioMs");
    expect(reports[0]).not.toHaveProperty("audioMs");
  });

  it.each([null, "text", {}, { text: 1 }, { response: "text" }])("gives a bad reply for %j", async (value) => {
    const { reply, reports } = run(new FakeAi([{ reply: value }]));
    await expect(reply).rejects.toMatchObject({ kind: "bad-reply" });
    expect(reports).toMatchObject([{ outcome: "bad-reply" }]);
  });

  it.each([
    [platformError(429), { kind: "rate-limited" }],
    [Object.assign(new Error("x"), { code: 3007 }), { kind: "unavailable", timedOut: true }],
    [platformError(503), { kind: "unavailable" }],
    [new Error("3030: Synthetic platform text"), { kind: "failed", code: 3030 }],
  ])("maps a platform error, and keeps no platform text", async (error, expected) => {
    const { reply, reports } = run(new FakeAi([{ error }]));
    const caught = await reply.catch((failure: unknown) => failure);
    expect(caught).toMatchObject(expected);
    expect(String(caught)).not.toContain("Synthetic");
    expect(reports).toMatchObject([{ outcome: expected.kind }]);
    expect(reports[0]).not.toHaveProperty("audioMs");
  });

  it("gives no-binding with no report when no model is there", async () => {
    await expect(workersAiTranscriber({}).transcribe(REQUEST)).rejects.toMatchObject({ kind: "no-binding" });
  });

  it("stops the wait after an abort, and makes no call when the abort came first", async () => {
    const page = new AbortController();
    const { reply, reports } = run({ run: () => new Promise(() => undefined) }, page.signal);
    page.abort();
    expect(await reply).toEqual({ end: "stopped" });
    expect(reports).toMatchObject([{ outcome: "stopped" }]);
    const ai = new FakeAi([]);
    const early = run(ai, page.signal);
    expect(await early.reply).toEqual({ end: "stopped" });
    expect([ai.calls, early.reports]).toEqual([[], []]);
  });
});
