import { describe, expect, it } from "vitest";
import { callPart, choicesReply, clefChoiceReply, firstPart, reasoningPart, sse, SSE_DONE, textPart, toolCallsReply, totalParts } from "../../test/fake-ai";
import { firstDifferingCall, liveReport, type ReportRecording, type ReportRun } from "./report";
import type { Signature, SignatureDone } from "./signature";

// The report of the live tier (slice 5 Task 29, spec "Assertions"). It is a pure function of the baseline and the runs.
// For each run that differs from the baseline, it gives the diff by item name. It names the first model call, by its key,
// whose reply differs between two runs. The count of the repaired texts shows as information only (spec decision 11).
// Synthetic data only.

function signature(done: SignatureDone[], repairedTexts = 0): Signature {
  return { decisions: [], done, decided: [], body: [], mapped: [], issues: [], unused: [], notRead: [], visionPages: [], drops: [], merged: 0, failedUnits: [], info: { repairedTexts } };
}

function done(name: string, value: string): SignatureDone {
  return { kind: "misfit", name, value, source: "clef", answers: [] };
}

const EXTRACT = "extract-facts||1111";
const MAP_A = "map-submission|p1,p2|2222";
const MAP_B = "map-submission|p3|3333";
const CLEF = "choose-option||4444";

function recording(id: string, reply: unknown, sequence = 1): ReportRecording {
  const [kind, unit] = id.split("|");
  return { key: { id, kind: kind!, ...(unit === "" ? {} : { unit }) }, sequence, reply };
}

function recordings(replies: Record<string, unknown>): ReportRecording[] {
  return Object.entries(replies).map(([id, reply]) => recording(id, reply));
}

const SAME = { [EXTRACT]: "facts", [MAP_A]: "map a", [MAP_B]: "map b", [CLEF]: "clef" };

function run(name: string, sig: Signature | null, replies: Record<string, unknown> = SAME, extra: Partial<ReportRun> = {}): ReportRun {
  return { name, complete: sig !== null, reason: sig === null ? "no review" : null, signature: sig, recordings: recordings(replies), ...extra };
}

const BASE = signature([done("ERN_Exempt", "Yes"), done("Turnover", "250000")]);

describe("liveReport", () => {
  it("passes when each run matches the baseline", () => {
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", BASE), run("run-3", BASE)] });
    expect(report.passed).toBe(true);
    expect(report.failedRuns).toEqual([]);
    expect(report.text).toContain("run-1: matches the baseline.");
    expect(report.text).toContain("Each run gave the same reply for each model call.");
  });

  it("names the decision that differs from the baseline, and the first model call whose reply differs, by its key", () => {
    const changed = signature([done("ERN_Exempt", "No"), done("Turnover", "250000")]);
    const report = liveReport({
      entryId: "presentation",
      baseline: BASE,
      runs: [run("run-1", BASE), run("run-2", changed, { ...SAME, [MAP_B]: "map b, other", [CLEF]: "clef" }), run("run-3", BASE)],
    });
    expect(report.passed).toBe(false);
    expect(report.failedRuns).toEqual(["run-2"]);
    expect(report.text).toContain("run-2: differs from the baseline:");
    expect(report.text).toContain('Done ERN_Exempt: value "Yes" -> "No"');
    expect(report.text).toContain(`run-2 against run-1: the first model call whose reply differs is ${MAP_B} (reply 1).`);
    expect(report.text).toContain("run-3 against run-1: each model call gave the same reply.");
  });

  it("orders the model calls by the steps of the ingestion, so a changed extract reply comes before a changed map reply", () => {
    const a = recordings(SAME);
    const b = recordings({ ...SAME, [MAP_A]: "other", [EXTRACT]: "other" });
    expect(firstDifferingCall(a, b)).toEqual({ id: EXTRACT, sequence: 1, how: "reply" });
  });

  it("puts the page reads first, because the vision pass runs before the extract call (review O3)", () => {
    const READ = "read-page||5555";
    const a = recordings({ ...SAME, [READ]: "page" });
    const b = recordings({ ...SAME, [READ]: "other page", [EXTRACT]: "other" });
    expect(firstDifferingCall(a, b)).toEqual({ id: READ, sequence: 1, how: "reply" });
  });

  it("shows no repaired-text count for a signature with no info", () => {
    const { info: _info, ...withoutInfo } = BASE;
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", withoutInfo as Signature)] });
    expect(report.text).toContain("Repaired texts (information only): run-1 0.");
    expect(report.text).not.toContain("undefined");
  });

  it("gives a call that only one run made when no shared call differs", () => {
    const a = recordings(SAME);
    const b = recordings({ [EXTRACT]: "facts", [MAP_A]: "map a", [MAP_B]: "map b", "choose-option||5555": "clef" });
    expect(firstDifferingCall(a, b)).toEqual({ id: CLEF, sequence: 1, how: "only-first" });
    expect(firstDifferingCall(b, a)).toEqual({ id: CLEF, sequence: 1, how: "only-second" });
    expect(firstDifferingCall(a, recordings(SAME))).toBeNull();
  });

  it("compares the replies as JSON with sorted keys, and compares each reply of a key by its number", () => {
    const a = [recording(EXTRACT, { b: 1, a: 2 }), recording(CLEF, "x", 1), recording(CLEF, "y", 2)];
    const b = [recording(EXTRACT, { a: 2, b: 1 }), recording(CLEF, "x", 1), recording(CLEF, "z", 2)];
    expect(firstDifferingCall(a, b)).toEqual({ id: CLEF, sequence: 2, how: "reply" });
  });

  it("marks an incomplete run as failed, and says that it cannot be a baseline", () => {
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", null, SAME, { reason: "1 model call failed" })] });
    expect(report.passed).toBe(false);
    expect(report.failedRuns).toEqual(["run-2"]);
    expect(report.text).toContain("run-2: incomplete: 1 model call failed. It cannot be a baseline.");
  });

  it("fails with the command to write a baseline when the entry has none", () => {
    const report = liveReport({ entryId: "presentation", baseline: null, runs: [run("run-1", BASE)] });
    expect(report.passed).toBe(false);
    expect(report.text).toContain("No baseline.json for presentation.");
    expect(report.text).toContain("pnpm e2e:baseline presentation --from <run-folder>");
  });

  it("shows the count of the repaired texts as information, and a change of it alone does not fail", () => {
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", signature(BASE.done, 2))] });
    expect(report.passed).toBe(true);
    expect(report.text).toContain("Repaired texts (information only): run-1 0, run-2 2.");
  });

  it("compares each run with the recordings of the entry when the entry has them", () => {
    const report = liveReport({
      entryId: "presentation",
      baseline: BASE,
      runs: [run("run-1", BASE, { ...SAME, [EXTRACT]: "new facts" })],
      reference: { name: "the recordings of the entry", recordings: recordings(SAME) },
    });
    expect(report.text).toContain(`run-1 against the recordings of the entry: the first model call whose reply differs is ${EXTRACT} (reply 1).`);
  });

  // The live runs of 2026-12-30: with stale recordings, the report compared each run only with them.
  it("compares each later run with the first run, also when the entry has recordings", () => {
    const reference = { name: "the recordings of the entry", recordings: recordings(SAME) };
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", BASE, { ...SAME, [EXTRACT]: "new facts" })], reference });
    expect(report.text.split("\n").slice(-3)).toEqual([
      `run-2 against run-1: the first model call whose reply differs is ${EXTRACT} (reply 1).`,
      "run-1 against the recordings of the entry: each model call gave the same reply.",
      `run-2 against the recordings of the entry: the first model call whose reply differs is ${EXTRACT} (reply 1).`,
    ]);
  });

  it("says that the recordings are stale when they hold no request of a run", () => {
    const reference = { name: "the recordings of the entry", recordings: recordings({ "read-page||old": "page", "extract-facts||old": "facts" }) };
    const report = liveReport({ entryId: "presentation", baseline: BASE, runs: [run("run-1", BASE), run("run-2", BASE), run("run-3", null, {})], reference });
    expect(report.text).toContain("run-2 against run-1: each model call gave the same reply.");
    expect(report.text).toContain("run-3 against run-1: the first model call that differs is");
    expect(report.text).toContain("run-1 against the recordings of the entry: no request of run-1 is in the recordings, so they are stale.");
    expect(report.text).toContain("run-2 against the recordings of the entry: no request of run-2 is in the recordings, so they are stale.");
    expect(report.text).toContain("run-3 against the recordings of the entry: run-3 has no recorded model call.");
  });
});

// The live runs 1 and 2 of 2026-12-30: each part of a stream has its own id, time, and padding, so two equal answers
// always counted as different, and the report named the first page read.
describe("firstDifferingCall and the answer of the model", () => {
  type Part = Record<string, unknown>;
  const differs = (a: unknown, b: unknown): boolean => firstDifferingCall([recording(EXTRACT, a)], [recording(EXTRACT, b)]) !== null;
  const stream = (...parts: Part[]): { sse: string } => ({ sse: parts.map(sse).join("") + SSE_DONE });
  // The same part from another run.
  const later = (part: Part): Part => ({ ...part, id: "chatcmpl-other", created: 1798090000, p: "abcdefgh" });
  const usual = stream(firstPart(600), reasoningPart("I think."), textPart("The answer"), textPart(" is 5.", "stop"), ...totalParts(600, 6));
  const call = (id: string, name: string, args: string): Part => callPart([{ index: 0, id, name, arguments: args }], "tool_calls");

  it("finds no difference in the ids, the times, the padding, the usage, the reasoning, or the borders of the parts", () => {
    const other = stream(...[firstPart(601), reasoningPart("I think again."), textPart("The"), textPart(" answer is 5.", "stop"), ...totalParts(601, 9, 64)].map(later));
    expect(differs(usual, other)).toBe(false);
  });

  it("finds a difference in the text", () => {
    expect(differs(usual, stream(firstPart(), textPart("The answer is 6.", "stop")))).toBe(true);
  });

  it("compares the name and the arguments of each tool call, and not its id", () => {
    const first = stream(firstPart(), call("a", "read", '{"x":1}'));
    expect(differs(first, stream(firstPart(), call("b", "read", '{"x":1}')))).toBe(false);
    expect(differs(first, stream(firstPart(), call("a", "write", '{"x":1}')))).toBe(true);
    expect(differs(first, stream(firstPart(), call("a", "read", '{"x":2}')))).toBe(true);
  });

  it("compares a chat reply with no stream in the same way, also with a stream", () => {
    const reply = (text: string, extra: object = {}): object => ({ id: "1", created: 1, usage: { total_tokens: 5 }, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text, ...extra } }] });
    expect(differs(reply("The answer is 5."), { ...reply("The answer is 5.", { reasoning: "x", reasoning_content: "x", refusal: null }), id: "2", created: 2, usage: { total_tokens: 9 } })).toBe(false);
    expect(differs(reply("The answer is 5."), usual)).toBe(false);
    expect(differs(reply("The answer is 5."), reply("The answer is 6."))).toBe(true);
    expect(differs(choicesReply("x"), choicesReply(null))).toBe(true);
    const tools = (id: string, args: string): object => ({ ...toolCallsReply([{ name: "read", arguments: args }]), id });
    expect(differs(tools("1", '{"x":1}'), tools("2", '{"x":1}'))).toBe(false);
    expect(differs(tools("1", '{"x":1}'), tools("1", '{"x":2}'))).toBe(true);
  });

  it("compares a whole reply that it cannot read as a complete chat reply", () => {
    // Clef, a refusal, a reply at the limit, and the older form with no choices.
    const refusal = (text: string): object => ({ choices: [{ message: { content: null, refusal: text } }] });
    const cut = (id: string): object => ({ id, choices: [{ finish_reason: "length", message: { content: "x" } }] });
    const pairs: [unknown, unknown][] = [
      [clefChoiceReply({ a: 0.9, b: 0.1 }), clefChoiceReply({ a: 0.8, b: 0.2 })],
      [refusal("no"), refusal("never")],
      [cut("1"), cut("2")],
      [cut("1"), choicesReply("x")],
      [{ response: "x" }, { response: "y" }],
      [{ ...choicesReply("x"), response: "x" }, { ...choicesReply("x"), response: "y" }],
    ];
    expect(pairs.filter(([a, b]) => !differs(a, b))).toEqual([]);
    expect(pairs.filter(([a]) => differs(a, structuredClone(a)))).toEqual([]);
  });

  it("compares the whole text of a stream that the reader refuses, or that has no complete answer", () => {
    const error = (message: string): { sse: string } => stream(textPart("x"), { error: { message } });
    const noFinish = (id: string): { sse: string } => stream({ ...textPart("x"), id });
    const noMark = (id: string): { sse: string } => ({ sse: sse({ ...textPart("x", "stop"), id }) });
    expect(differs(error("one"), error("two"))).toBe(true);
    expect(differs(noFinish("1"), noFinish("2"))).toBe(true);
    expect(differs(noMark("1"), noMark("2"))).toBe(true);
    expect(differs(noMark("1"), stream(textPart("x", "stop")))).toBe(true);
    expect(differs(error("one"), error("one"))).toBe(false);
  });
});
