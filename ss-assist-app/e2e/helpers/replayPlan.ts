import type { Signature } from "./signature";

// What replay.spec.ts checks for one corpus entry (slice 5 Task 30, review O2), and the message of its transcript
// assertion (review R1). It is pure, so that vitest tests it.

// The limits of the waits for a replayed run. The replay takes a few seconds, and the time limit of a Playwright test is
// 30 s. So a run that hangs stops here first, and the test gives its own message (review O5).
export const RUN_END = { timeoutMs: 15_000, quietMs: 1_000, pollMs: 200, noCallMs: 10_000 };
export const QUIET = { timeoutMs: 15_000, quietMs: 1_000, pollMs: 200 };

type Env = Record<string, string | undefined>;

export type ReplayPlan = { check: "signature" } | { check: "transcript"; note: string } | { check: "fail"; message: string };

// aiEnv: the mode that the config chose (metadata.aiEnv of playwright.config.ts). env: the env of the run. The mode is
// the default mode when the env sets none. Then the config chose replay mode, or refuse mode when no entry has recordings.
// - Replay mode and recordings: check the whole run. An entry with recordings needs a baseline.
// - Default mode, a baseline, and no recordings: fail, because the baseline cannot be checked.
// - Default mode, or replay mode of the env, with no recordings: check the transcript and the mocks only.
// - A mode of the env other than replay: check the transcript and the mocks only, and name the env.
export function replayPlanOf(input: { aiEnv: Env; env: Env; recordings: string | null; baseline: Signature | null; entryId: string }): ReplayPlan {
  const { aiEnv, env, recordings, baseline, entryId } = input;
  const envMode = env.ASSIST_E2E_AI_MODE;
  const fromEnv = envMode !== undefined && envMode !== "";
  const mode = aiEnv.ASSIST_E2E_AI_MODE ?? (fromEnv ? envMode : "refuse");
  if (fromEnv && mode !== "replay") {
    return { check: "transcript", note: `ASSIST_E2E_AI_MODE=${envMode} in the env, so the test checks the transcript and the mocks of ${entryId} only.` };
  }
  if (recordings !== null && mode === "replay") {
    if (baseline === null) return { check: "fail", message: `${entryId} has recordings but no baseline.json. Run pnpm e2e:baseline ${entryId} --from <run-folder>.` };
    return { check: "signature" };
  }
  if (!fromEnv && baseline !== null) {
    return { check: "fail", message: `${entryId} has baseline.json but no recordings/, so its signature cannot be checked. Run pnpm e2e:live ${entryId} --update-recordings.` };
  }
  return { check: "transcript", note: `${entryId} has no recordings/, so the test checks the transcript and the mocks only. Run pnpm e2e:live ${entryId} --update-recordings.` };
}

// The message of the transcript assertion: the stale reports of the run, or none. A change to a read-page prompt, image,
// or option words also changes the transcript, so the transcript assertion fails first. Its message then names each
// changed part (spec success criterion 3).
export function transcriptMessage(entryId: string, misses: readonly string[]): string | undefined {
  if (misses.length === 0) return undefined;
  const calls = misses.length === 1 ? "1 model call" : `${misses.length} model calls`;
  return `stale recording: ${calls} of ${entryId} have no recording. Run the live tier, then pnpm e2e:live ${entryId} --update-recordings.\n${misses.join("\n")}`;
}

// A miss of a read-page call, in each form of the recorder (recorder/stale.ts and recorder/server.ts).
const READ_PAGE_MISS = /^stale recording: (no recording of the call kind read-page\.|no recording has the key of this read-page call |the run asked for reply \d+ of the key read-page\|)/;

// Why pnpm e2e:transcript must not write transcript.txt, or undefined when it can (review O6). A missed read-page call gives
// a page that the model did not read, so the transcript is wrong. A miss of another kind does not count, because a
// changed transcript always makes the extract-facts call miss. updates is updateSnapshots of the Playwright config.
export function snapshotRefusal(entryId: string, updates: string, misses: readonly string[]): string | undefined {
  const pages = misses.filter((miss) => READ_PAGE_MISS.test(miss));
  if (updates === "none" || pages.length === 0) return undefined;
  return `transcript.txt of ${entryId} did not change. ${transcriptMessage(entryId, pages)}`;
}
