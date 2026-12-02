import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { livePlanOf, readBaseline, readRunFolder, runVerdict, writeRunFile, type RunFile } from "./live";
import type { Signature } from "./signature";

// The run folders of the live tier (slice 5 Task 29). The launcher (e2e/scripts/live.mjs) gives the plan to the spec as
// env values. Each run writes run.json, signature.json, and recordings/. A run is complete only when the review opened,
// the signature was read, and each model call that started was recorded. Only a complete run can be a baseline source.

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-live-"));
  folders.push(path);
  return path;
}

const SIGNATURE: Signature = { decisions: [], done: [], decided: [], body: [], mapped: [], issues: [], unused: [], notRead: [], visionPages: [], drops: [], merged: 0, failedUnits: [], info: { repairedTexts: 0 } };

describe("livePlanOf", () => {
  it("reads the folder of the entry and the date, the first run number, and the count of runs", () => {
    expect(livePlanOf({ ASSIST_E2E_LIVE_DIR: "/runs/2026-12-02/presentation", ASSIST_E2E_LIVE_FIRST: "4", ASSIST_E2E_LIVE_RUNS: "3" })).toEqual({
      dir: "/runs/2026-12-02/presentation",
      runs: [4, 5, 6],
    });
  });

  it("refuses a missing or bad value, and names the command of the live tier", () => {
    expect(() => livePlanOf({})).toThrow(/pnpm e2e:live <entry-id>/);
    expect(() => livePlanOf({ ASSIST_E2E_LIVE_DIR: "/runs", ASSIST_E2E_LIVE_FIRST: "0", ASSIST_E2E_LIVE_RUNS: "3" })).toThrow(/ASSIST_E2E_LIVE_FIRST/);
    expect(() => livePlanOf({ ASSIST_E2E_LIVE_DIR: "/runs", ASSIST_E2E_LIVE_FIRST: "1", ASSIST_E2E_LIVE_RUNS: "x" })).toThrow(/ASSIST_E2E_LIVE_RUNS/);
    expect(() => livePlanOf({ ASSIST_E2E_LIVE_DIR: "relative", ASSIST_E2E_LIVE_FIRST: "1", ASSIST_E2E_LIVE_RUNS: "3" })).toThrow(/ASSIST_E2E_LIVE_DIR/);
  });
});

describe("runVerdict", () => {
  const all = { attempts: 4, recorded: 4, failed: 0, stray: 0 };

  it("is complete when the review opened, the signature was read, and each call that started was recorded", () => {
    expect(runVerdict({ calls: all, reviewOpen: true, signature: SIGNATURE })).toEqual({ complete: true, reason: null });
  });

  it("is incomplete when a model call failed, and names the count", () => {
    expect(runVerdict({ calls: { attempts: 4, recorded: 3, failed: 1, stray: 0 }, reviewOpen: true, signature: SIGNATURE })).toEqual({ complete: false, reason: "1 model call failed and recorded nothing" });
  });

  it("names the first error text when a model call failed (first live run)", () => {
    expect(runVerdict({ calls: { attempts: 3, recorded: 2, failed: 1, stray: 0 }, failures: ["Error (status 408): AiError: 3046: Request timeout"], reviewOpen: false, signature: null })).toEqual({
      complete: false,
      reason: "1 model call failed and recorded nothing. First error: Error (status 408): AiError: 3046: Request timeout",
    });
  });

  it("is incomplete when a call started and was neither recorded nor failed", () => {
    expect(runVerdict({ calls: { attempts: 4, recorded: 3, failed: 0, stray: 0 }, reviewOpen: true, signature: SIGNATURE }).complete).toBe(false);
  });

  it("is incomplete when a call of an earlier run ended in this run (review R1)", () => {
    expect(runVerdict({ calls: { ...all, stray: 1 }, reviewOpen: true, signature: SIGNATURE })).toEqual({ complete: false, reason: "1 model call of an earlier run ended during this run" });
  });

  it("is incomplete when the counts changed while the review was copied (review O6)", () => {
    expect(runVerdict({ calls: all, callsAfterCopy: all, reviewOpen: true, signature: SIGNATURE })).toEqual({ complete: true, reason: null });
    expect(runVerdict({ calls: all, callsAfterCopy: { ...all, attempts: 5 }, reviewOpen: true, signature: SIGNATURE })).toEqual({
      complete: false,
      reason: "a model call started or ended while the review was copied",
    });
    expect(runVerdict({ calls: all, callsAfterCopy: null, reviewOpen: true, signature: SIGNATURE }).complete).toBe(false);
  });

  it("is incomplete with no model call, no review, no signature, or no counts", () => {
    expect(runVerdict({ calls: { attempts: 0, recorded: 0, failed: 0, stray: 0 }, reviewOpen: true, signature: SIGNATURE }).complete).toBe(false);
    expect(runVerdict({ calls: all, reviewOpen: false, signature: null }).reason).toBe("the review did not open");
    expect(runVerdict({ calls: all, reviewOpen: true, signature: null }).reason).toBe("the signature could not be read");
    expect(runVerdict({ calls: null, reviewOpen: true, signature: SIGNATURE }).complete).toBe(false);
  });
});

describe("the run folder", () => {
  it("gives back run.json, signature.json, and the recordings of a run", () => {
    const dir = join(folder(), "run-2");
    const file: RunFile = { version: 1, entry: "presentation", run: 2, complete: true, reason: null, calls: { attempts: 1, recorded: 1, failed: 0, stray: 0 } };
    writeRunFile(dir, file, SIGNATURE);
    mkdirSync(join(dir, "recordings"));
    writeFileSync(join(dir, "recordings", "extract-facts-1111-1.json"), JSON.stringify({ version: 1, key: { id: "extract-facts||1111", kind: "extract-facts", hash: "1111" }, sequence: 1, reply: "r" }));
    const read = readRunFolder(dir);
    expect(read.name).toBe("run-2");
    expect(read.run).toEqual(file);
    expect(read.signature).toEqual(SIGNATURE);
    expect(read.recordings).toEqual([{ key: { id: "extract-facts||1111", kind: "extract-facts", hash: "1111" }, sequence: 1, reply: "r" }]);
  });

  it("gives no signature and no run file for a run that stopped early", () => {
    const dir = join(folder(), "run-1");
    mkdirSync(dir);
    expect(readRunFolder(dir)).toEqual({ name: "run-1", run: null, signature: null, recordings: [] });
  });

  it("writes an incomplete run with no signature file", () => {
    const dir = join(folder(), "run-3");
    writeRunFile(dir, { version: 1, entry: "presentation", run: 3, complete: false, reason: "the review did not open", calls: null });
    expect(readRunFolder(dir).signature).toBeNull();
    expect(readRunFolder(dir).run?.complete).toBe(false);
  });
});

describe("readBaseline", () => {
  it("gives the baseline of the entry, or null when the entry has none", () => {
    const dir = folder();
    expect(readBaseline(dir)).toBeNull();
    writeFileSync(join(dir, "baseline.json"), JSON.stringify(SIGNATURE));
    expect(readBaseline(dir)).toEqual(SIGNATURE);
  });
});
