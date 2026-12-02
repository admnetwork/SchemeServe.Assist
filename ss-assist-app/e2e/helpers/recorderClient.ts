import { recorderUrlOf } from "../global-setup";
import type { RecorderStatus } from "../recorder/server";

// The client of the recorder for the live spec (slice 5 Task 29). It runs in the Playwright worker, in Node, so it
// sends no Origin header. The recorder answers on 127.0.0.1 only.
export type RecorderClient = { reset(run: number): Promise<void>; status(): Promise<RecorderStatus> };

export function recorderClient(env: Record<string, string | undefined> = process.env): RecorderClient {
  const url = recorderUrlOf(env);
  return {
    async reset(run) {
      const response = await fetch(`${url}/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ run }) });
      if (response.status !== 204) throw new Error(`The recorder refused the reset of run ${run} with HTTP ${response.status}.`);
    },
    async status() {
      const response = await fetch(`${url}/status`);
      if (!response.ok) throw new Error(`The recorder gave HTTP ${response.status} for its status.`);
      return (await response.json()) as RecorderStatus;
    },
  };
}
