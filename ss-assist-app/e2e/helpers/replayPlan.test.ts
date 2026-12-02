import { describe, expect, it } from "vitest";
import { replayPlanOf, transcriptMessage } from "./replayPlan";
import type { Signature } from "./signature";

// What replay.spec.ts checks for one entry (slice 5 Task 30, review O2), and the message of its transcript assertion
// (review R1). The transcript assertion runs first (spec success criterion 2). A change to a read-page prompt, image, or
// option words changes the transcript too, so its message must carry the stale report (spec success criterion 3).

const BASELINE = { done: [], body: [] } as unknown as Signature;
const REPLAY = { ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: "/corpus/a/recordings" };

describe("replayPlanOf", () => {
  it("checks the whole run of an entry with recordings and a baseline in replay mode", () => {
    expect(replayPlanOf({ aiEnv: REPLAY, env: {}, recordings: "/corpus/a/recordings", baseline: BASELINE, entryId: "a" })).toEqual({ check: "signature" });
  });

  it("fails an entry with recordings and no baseline", () => {
    const plan = replayPlanOf({ aiEnv: REPLAY, env: {}, recordings: "/corpus/a/recordings", baseline: null, entryId: "a" });
    expect(plan).toMatchObject({ check: "fail" });
    expect(plan.check === "fail" && plan.message).toMatch(/a has recordings but no baseline\.json/);
  });

  it("in the default mode, fails an entry with a baseline and no recordings, also when no entry has recordings", () => {
    for (const aiEnv of [REPLAY, {}]) {
      const plan = replayPlanOf({ aiEnv, env: {}, recordings: null, baseline: BASELINE, entryId: "b" });
      expect(plan).toMatchObject({ check: "fail" });
      expect(plan.check === "fail" && plan.message).toMatch(/b has baseline\.json but no recordings\/.*pnpm e2e:live b --update-recordings/);
    }
  });

  it("in the default mode, checks only the transcript and the mocks of an entry with no baseline and no recordings, and says why", () => {
    expect(replayPlanOf({ aiEnv: REPLAY, env: {}, recordings: null, baseline: null, entryId: "c" })).toEqual({ check: "transcript", note: expect.stringMatching(/^c has no recordings\//) });
  });

  it("checks only the transcript and the mocks when the env sets a mode other than replay, and names the env", () => {
    for (const mode of ["refuse", "record"]) {
      const plan = replayPlanOf({ aiEnv: {}, env: { ASSIST_E2E_AI_MODE: mode }, recordings: "/corpus/a/recordings", baseline: BASELINE, entryId: "a" });
      expect(plan).toEqual({ check: "transcript", note: expect.stringContaining(`ASSIST_E2E_AI_MODE=${mode}`) });
      expect(plan.check === "transcript" && plan.note).not.toMatch(/has no recordings/);
    }
  });

  it("when the env sets replay mode, checks an entry with no recordings for its transcript only", () => {
    expect(replayPlanOf({ aiEnv: {}, env: REPLAY, recordings: null, baseline: BASELINE, entryId: "b" })).toEqual({ check: "transcript", note: expect.stringMatching(/^b has no recordings\//) });
  });
});

describe("transcriptMessage", () => {
  it("gives no message when no model call missed", () => {
    expect(transcriptMessage("a", [])).toBeUndefined();
  });

  it("gives each stale report of the run, so a changed read-page call names its changed part", () => {
    const misses = [
      "stale recording: no recording has the key of this read-page call (hash 0123456789ab). Against the nearest recording, read-page-1.json in /r, the changed parts are: the system prompt.",
      "stale recording: no recording has the key of this extract-facts call (hash ba9876543210). Against the nearest recording, extract-facts-1.json in /r, the changed parts are: the transcript.",
    ];
    const message = transcriptMessage("a", misses);
    expect(message).toMatch(/^stale recording: 2 model calls of a have no recording/);
    for (const miss of misses) expect(message).toContain(miss);
  });
});
