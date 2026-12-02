import { describe, expect, it } from "vitest";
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
});
