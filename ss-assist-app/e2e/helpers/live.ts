import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import type { CallCounts } from "../recorder/server";
import type { ReportRecording } from "./report";
import type { Signature } from "./signature";

// The run folders of the live tier (slice 5 Task 29). The launcher e2e/scripts/live.mjs gives the plan to the spec as
// env values. Each run writes, in <dir>/run-<n>/:
// - run.json: the entry, the run number, whether the run is complete, the reason when it is not, and the call counts.
// - signature.json: the signature of the review, only when the run read it.
// - recordings/: one file for each model call, written by the recorder.
// A run is complete only when the review opened, the signature was read, the recorder recorded each model call that
// started, no call of an earlier run ended during the run, and the counts did not change during the copy. A failed real
// call records nothing, so a run with one is incomplete. Only a complete run can be a baseline source
// (e2e/scripts/live-tier.mjs, writeBaseline).

type ProcessEnv = Record<string, string | undefined>;

export type LivePlan = { dir: string; runs: number[] };

// failures: the error text of each failed model call of the run (recorder/errorText.ts). Absent in an older run.json.
export type RunFile = { version: 1; entry: string; run: number; complete: boolean; reason: string | null; calls: CallCounts | null; failures?: string[] };

export type RunFolder = { name: string; run: RunFile | null; signature: Signature | null; recordings: ReportRecording[] };

export const RUN_FILE = "run.json";
export const SIGNATURE_FILE = "signature.json";
export const BASELINE_FILE = "baseline.json";
export const RECORDINGS_FOLDER = "recordings";

const LAUNCH = "Run the live tier with pnpm e2e:live <entry-id>.";

function wholeNumber(env: ProcessEnv, name: string): number {
  const text = env[name];
  if (text === undefined || !/^\d+$/.test(text) || Number(text) < 1) throw new Error(`${name} must be a whole number from 1. ${LAUNCH}`);
  return Number(text);
}

export function livePlanOf(env: ProcessEnv): LivePlan {
  const dir = env.ASSIST_E2E_LIVE_DIR;
  if (dir === undefined || dir === "") throw new Error(`The live tier has no plan. ${LAUNCH}`);
  if (!isAbsolute(dir)) throw new Error(`ASSIST_E2E_LIVE_DIR must be an absolute path. ${LAUNCH}`);
  const first = wholeNumber(env, "ASSIST_E2E_LIVE_FIRST");
  const count = wholeNumber(env, "ASSIST_E2E_LIVE_RUNS");
  return { dir, runs: Array.from({ length: count }, (_, index) => first + index) };
}

export function sameCounts(a: CallCounts, b: CallCounts): boolean {
  return a.attempts === b.attempts && a.recorded === b.recorded && a.failed === b.failed && a.stray === b.stray;
}

// callsAfterCopy: the counts after the copy of the review. undefined when the run did not read them. They must equal
// calls, else a model call started or ended while the review was copied (review O6 of Task 29).
// failures: the error texts of the failed calls. The reason of a run with a failed call names the first one.
export function runVerdict(input: {
  calls: CallCounts | null;
  callsAfterCopy?: CallCounts | null;
  failures?: readonly string[];
  reviewOpen: boolean;
  signature: Signature | null;
}): { complete: boolean; reason: string | null } {
  const { calls, callsAfterCopy, failures, reviewOpen, signature } = input;
  if (calls === null) return { complete: false, reason: "the recorder gave no call counts" };
  if (calls.stray > 0) return { complete: false, reason: `${calls.stray} model ${calls.stray === 1 ? "call" : "calls"} of an earlier run ended during this run` };
  if (calls.failed > 0) {
    const first = failures?.[0];
    const reason = `${calls.failed} model ${calls.failed === 1 ? "call" : "calls"} failed and recorded nothing`;
    return { complete: false, reason: first === undefined ? reason : `${reason}. First error: ${first}` };
  }
  if (calls.attempts === 0) return { complete: false, reason: "the run made no model call" };
  if (calls.recorded !== calls.attempts) return { complete: false, reason: `${calls.attempts - calls.recorded} of ${calls.attempts} model calls did not end` };
  if (!reviewOpen) return { complete: false, reason: "the review did not open" };
  if (signature === null) return { complete: false, reason: "the signature could not be read" };
  if (callsAfterCopy !== undefined && (callsAfterCopy === null || !sameCounts(callsAfterCopy, calls))) {
    return { complete: false, reason: "a model call started or ended while the review was copied" };
  }
  return { complete: true, reason: null };
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

// Writes run.json, and signature.json when the run read one.
export function writeRunFile(dir: string, file: RunFile, signature?: Signature): void {
  mkdirSync(dir, { recursive: true });
  if (signature !== undefined) writeFileSync(join(dir, SIGNATURE_FILE), json(signature));
  writeFileSync(join(dir, RUN_FILE), json(file));
}

// The key, the number, and the reply of each recording in a folder. A missing folder gives none.
export function readRecordings(recordingsDir: string): ReportRecording[] {
  if (!existsSync(recordingsDir)) return [];
  return readdirSync(recordingsDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const { key, sequence, reply } = readJson(join(recordingsDir, name)) as ReportRecording;
      return { key, sequence, reply };
    });
}

export function readRunFolder(dir: string): RunFolder {
  const at = (name: string): string => join(dir, name);
  const run = existsSync(at(RUN_FILE)) ? (readJson(at(RUN_FILE)) as RunFile) : null;
  const signature = existsSync(at(SIGNATURE_FILE)) ? (readJson(at(SIGNATURE_FILE)) as Signature) : null;
  return { name: basename(dir), run, signature, recordings: readRecordings(at(RECORDINGS_FOLDER)) };
}

// The baseline of an entry, or null when the entry has none. Nic approves each one (pnpm e2e:baseline).
export function readBaseline(entryDir: string): Signature | null {
  const path = join(entryDir, BASELINE_FILE);
  return existsSync(path) ? (readJson(path) as Signature) : null;
}
