import { delimiter } from "node:path";
import { startRecorder, type RecorderOptions } from "./recorder/server";

// The Playwright global setup of the e2e tests (slice 5 Task 28). It starts the recorder when the mode needs it, and gives
// Playwright a teardown that stops it. In refuse mode, the mode of pnpm e2e, it does nothing. The environment of the
// Playwright process chooses the mode:
// - ASSIST_E2E_AI_MODE: refuse (the default), record, replay, or watch. Watch needs no recorder, because the start-to-end run
//   (e2e/spec-live) collects the calls itself, on the same port.
// - ASSIST_E2E_RECORDER_PORT: the port of the recorder on 127.0.0.1. The default is 8792.
// - ASSIST_E2E_RECORD_DIR: the output folder of record mode.
// - ASSIST_E2E_RECORDINGS_DIR: the recordings folders of replay mode, separated by the path delimiter.
// workerVarFlags gives the same mode and the recorder URL to the e2e Worker, as wrangler dev --var flags.

type ProcessEnv = Record<string, string | undefined>;

const DEFAULT_RECORDER_PORT = 8792;

function modeOf(env: ProcessEnv): "refuse" | "record" | "replay" | "watch" {
  const mode = env.ASSIST_E2E_AI_MODE;
  if (mode === undefined || mode === "" || mode === "refuse") return "refuse";
  if (mode === "record" || mode === "replay" || mode === "watch") return mode;
  throw new Error("ASSIST_E2E_AI_MODE must be refuse, record, replay, or watch.");
}

function portOf(env: ProcessEnv): number {
  const text = env.ASSIST_E2E_RECORDER_PORT;
  if (text === undefined || text === "") return DEFAULT_RECORDER_PORT;
  const port = Number(text);
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) throw new Error("ASSIST_E2E_RECORDER_PORT must be a port from 1 to 65535.");
  return port;
}

function required(env: ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") throw new Error(`${name} must name a folder in this mode.`);
  return value;
}

// The options of the recorder, or undefined in refuse mode. A bad setting stops the run before a browser starts.
export function recorderOptionsOf(env: ProcessEnv): RecorderOptions | undefined {
  const mode = modeOf(env);
  if (mode === "refuse" || mode === "watch") return undefined;
  const port = portOf(env);
  if (mode === "record") return { mode, outDir: required(env, "ASSIST_E2E_RECORD_DIR"), port };
  const recordingsDirs = required(env, "ASSIST_E2E_RECORDINGS_DIR").split(delimiter).filter((dir) => dir !== "");
  return { mode, recordingsDirs, port };
}

// The recorder URL for a client in Node, such as the live spec: 127.0.0.1 and the port of the env.
export function recorderUrlOf(env: ProcessEnv): string {
  return `http://127.0.0.1:${portOf(env)}`;
}

// The --var flags of wrangler dev that give the mode and the recorder URL to the e2e Worker (e2e/ai-mode.ts). Refuse mode
// gives no flag, so the default run does not change.
export function workerVarFlags(env: ProcessEnv): string {
  // This also checks the settings of the mode.
  recorderOptionsOf(env);
  const mode = modeOf(env);
  return mode === "refuse" ? "" : ` --var E2E_AI_MODE:${mode} --var E2E_RECORDER_URL:${recorderUrlOf(env)}`;
}

export default async function globalSetup(_config?: unknown, env: ProcessEnv = process.env): Promise<(() => Promise<void>) | undefined> {
  const options = recorderOptionsOf(env);
  if (options === undefined) return undefined;
  const recorder = await startRecorder(options);
  return () => recorder.stop();
}
