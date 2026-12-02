import { recorderUrlOf } from "../global-setup";
import type { RecorderStatus } from "../recorder/server";

// The client of the recorder for the live spec (slice 5 Task 29) and the replay spec (Task 30). It runs in the Playwright
// worker, in Node, so it sends no Origin header. The recorder answers on 127.0.0.1 only.
// - reset(run): record mode. The next recordings go to the folder of the run.
// - select(recordings): replay mode. The next replies come from that recordings folder only, or from none with null.
// - misses(): the stale reports since the last reset.
export type RecorderClient = { reset(run: number): Promise<void>; select(recordings: string | null): Promise<void>; status(): Promise<RecorderStatus>; misses(): Promise<string[]> };

// True when the recorder of this run is in replay mode: the mode that the config chose (metadata.aiEnv of
// playwright.config.ts), else the mode of the env.
export function isReplayRun(metadata: unknown, env: Record<string, string | undefined> = process.env): boolean {
  const chosen = typeof metadata === "object" && metadata !== null ? (metadata as { aiEnv?: Record<string, string> }).aiEnv : undefined;
  return (chosen?.ASSIST_E2E_AI_MODE ?? env.ASSIST_E2E_AI_MODE) === "replay";
}

export function recorderClient(env: Record<string, string | undefined> = process.env): RecorderClient {
  const url = recorderUrlOf(env);
  return {
    async reset(run) {
      const response = await fetch(`${url}/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ run }) });
      if (response.status !== 204) throw new Error(`The recorder refused the reset of run ${run} with HTTP ${response.status}.`);
    },
    async select(recordings) {
      const response = await fetch(`${url}/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recordings }) });
      if (response.status !== 204) throw new Error(`The recorder refused the recordings folder with HTTP ${response.status}. Is it in replay mode, with that folder loaded?`);
    },
    async misses() {
      const response = await fetch(`${url}/misses`);
      if (!response.ok) throw new Error(`The recorder gave HTTP ${response.status} for its misses.`);
      const body = (await response.json()) as { misses?: unknown };
      if (!Array.isArray(body.misses) || !body.misses.every((miss) => typeof miss === "string")) throw new Error("The recorder gave misses that are not a list of texts.");
      return body.misses;
    },
    async status() {
      const response = await fetch(`${url}/status`);
      if (!response.ok) throw new Error(`The recorder gave HTTP ${response.status} for its status.`);
      return (await response.json()) as RecorderStatus;
    },
  };
}
