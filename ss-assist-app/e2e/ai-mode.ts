import type { AiBinding } from "../src/worker/model";
import { recordingAi, replayingAi, type KeepAlive, type RecorderFetch } from "./recorder/bindings";
import { watchingAi } from "./recorder/watching";
import { refusingAi } from "./refusing-ai";

// The choice of the env.AI binding of the e2e Worker (slice 5 Task 28). Two Worker vars choose it:
// - E2E_AI_MODE: refuse, record, replay, or watch. Watch is for the start-to-end run (e2e/spec-live). A missing or unknown mode gives refuse. pnpm e2e sets no mode.
// - E2E_RECORDER_URL: the recorder, as http on 127.0.0.1 with a port, and no path, user, query, or fragment. Any other
//   URL gives refuse, so the Worker never sends a model call or a reply to a host that is not loopback.
// The Playwright config passes the two vars to wrangler dev with --var (e2e/global-setup.ts, workerVarFlags).

export type E2eAiVars = { AI?: AiBinding; E2E_AI_MODE?: unknown; E2E_RECORDER_URL?: unknown };

export type AiMode = { mode: "refuse"; reason?: "unknown-mode" | "recorder-url-refused" } | { mode: "record" | "replay" | "watch"; recorder: string };

// The origin of a recorder URL that is http on 127.0.0.1, or undefined.
export function recorderOrigin(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const plain = url.username === "" && url.password === "" && url.search === "" && url.hash === "" && url.pathname === "/";
  return url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port !== "" && plain ? url.origin : undefined;
}

export function aiModeOf(vars: E2eAiVars): AiMode {
  const mode = vars.E2E_AI_MODE;
  if (mode === undefined || mode === "" || mode === "refuse") return { mode: "refuse" };
  if (mode !== "record" && mode !== "replay" && mode !== "watch") return { mode: "refuse", reason: "unknown-mode" };
  const recorder = recorderOrigin(vars.E2E_RECORDER_URL);
  return recorder === undefined ? { mode: "refuse", reason: "recorder-url-refused" } : { mode, recorder };
}

// keep is the waitUntil of the Worker. The record binding and the watch binding need it.
export function chooseAi(vars: E2eAiVars, fetcher?: RecorderFetch, keep?: KeepAlive): AiBinding {
  const chosen = aiModeOf(vars);
  if (chosen.mode === "record") return recordingAi(vars.AI, new URL(chosen.recorder), fetcher, keep);
  if (chosen.mode === "watch") return watchingAi(vars.AI, new URL(chosen.recorder), fetcher, undefined, keep);
  if (chosen.mode === "replay") return replayingAi(new URL(chosen.recorder), fetcher);
  return refusingAi();
}
