import { expect, test } from "../../fixtures/corpusFixtures";
import { isReplayRun, recorderClient } from "../../helpers/recorderClient";
import { QUIET, replayPlanOf, RUN_END, snapshotRefusal, transcriptMessage, type ReplayPlan } from "../../helpers/replayPlan";
import { diffSignatures, signatureOf } from "../../helpers/signature";
import type { CorpusEntry } from "../../helpers/corpusEntry";
import type { TestInfo } from "@playwright/test";

// The replay tier (slice 5 spec "Assertions", Tasks 26 and 30). playwright.config.ts runs this spec once for each corpus
// entry, in the project of the entry. pnpm e2e runs in replay mode when an entry has recordings/ (defaultAiEnvOf in
// e2e/helpers/configParts.ts). The replay binding of the e2e Worker then gets each model reply from the recorder, and
// never calls a model. For each entry the test asserts, in this order:
// 1. the transcript of the extract-facts request equals transcript.txt. A read-page call runs before it, so a stale
//    read-page recording changes the transcript too. The message of this assertion then holds the stale reports
//    (review R1);
// 2. no model call missed its recording ("stale recording", read from the recorder's GET /misses, because the model
//    adapter turns each model error into a fixed message), and the run used each recording of the entry (GET /unused);
// 3. the decision signature equals baseline.json;
// 4. every SchemeServe call matched a mock (also at the teardown of the mocks fixture).
// replayPlanOf (e2e/helpers/replayPlan.ts) chooses what the test checks. An entry with no recordings is checked for its
// transcript and its mocks only, and the test says why in an annotation. Its calls miss or are refused, and the run
// stops after the extract-facts call, as in Task 26. In the default mode, an entry with a baseline and no recordings
// fails.

const recorder = recorderClient();

function replayMode(testInfo: TestInfo): boolean {
  return isReplayRun(testInfo.config.metadata);
}

function planOf(entry: CorpusEntry, testInfo: TestInfo): ReplayPlan {
  const aiEnv = (testInfo.config.metadata as { aiEnv?: Record<string, string> }).aiEnv ?? {};
  return replayPlanOf({ aiEnv, env: process.env, recordings: entry.recordings, baseline: entry.baseline, entryId: entry.id });
}

// Each test starts with the replies of its own entry, from reply 1 of each key (review O3 of Task 28). An entry with no
// recordings selects none, so it cannot get the reply of another entry.
test.beforeEach(async ({ entry }, testInfo) => {
  if (entry === undefined || !replayMode(testInfo)) return;
  await recorder.select(entry.recordings);
});

// A failed test keeps the stale reports of its run in the Playwright report, also when it failed before step 2.
test.afterEach(async ({}, testInfo) => {
  if (!replayMode(testInfo) || testInfo.status === testInfo.expectedStatus) return;
  const misses = await recorder.misses().catch(() => []);
  if (misses.length > 0) await testInfo.attach("stale-recordings.txt", { body: misses.join("\n"), contentType: "text/plain" });
});

// Expectation Source: transcript.txt of the corpus entry. Nic reviews each change to it (pnpm e2e:transcript).
// Expectation Source: baseline.json of the corpus entry. Nic approves it (pnpm e2e:baseline), and the recordings come
// from a live run with that signature (pnpm e2e:live <entry-id> --update-recordings).
// Expectation Source (mixed): the SchemeServe calls from the mocks/ of the entry, because every call must match a mock.
test("When the person drops the submission of the entry, Then the model gets the reviewed transcript, and the replayed review gives the baseline signature", async ({
  entry,
  ingestion,
  mockSession,
}, testInfo) => {
  if (entry === undefined) throw new Error("No corpus entry.");
  await ingestion.openDrop(entry);
  const run = await ingestion.dropSubmission(entry);
  const plan = planOf(entry, testInfo);
  // The misses so far: the read-page calls run before the extract-facts request.
  const missesBefore = plan.check === "signature" ? await recorder.misses() : [];

  // An entry with missing recordings or no baseline stops here, before pnpm e2e:transcript can write a wrong snapshot.
  if (plan.check === "fail") throw new Error(plan.message);
  // pnpm e2e:transcript writes the snapshot, so a stale read-page recording must stop the test before it.
  const refusal = snapshotRefusal(entry.id, testInfo.config.updateSnapshots, missesBefore);
  if (refusal !== undefined) throw new Error(refusal);

  expect(run.transcript, transcriptMessage(entry.id, missesBefore)).toMatchSnapshot([entry.id, "transcript.txt"]);

  if (plan.check === "transcript") {
    testInfo.annotations.push({ type: "no recordings", description: plan.note });
    // The calls of this run end before the next test selects its recordings, so no late miss reaches it (review N2).
    if (replayMode(testInfo)) await ingestion.waitForQuietCalls({ status: () => recorder.status(), ...QUIET });
  } else {
    const end = await ingestion.waitForRunEnd({ status: () => recorder.status(), ...RUN_END });
    const misses = await recorder.misses();
    expect(misses, `stale recording: a model call of ${entry.id} has no recording. Run the live tier, then pnpm e2e:live ${entry.id} --update-recordings`).toEqual([]);
    expect({ end: end.end, reviewOpen: end.reviewOpen }, "the replayed run did not end with an open review").toEqual({ end: "ended", reviewOpen: true });
    expect(await recorder.unused(), `recordings of ${entry.id} that no model call of the run used`).toEqual([]);
    const baseline = entry.baseline;
    if (baseline === null) throw new Error(`${entry.id} has recordings but no baseline.json.`);
    const signature = signatureOf(await ingestion.copyReview());
    expect(diffSignatures(baseline, signature), `the replayed signature of ${entry.id} differs from baseline.json`).toEqual([]);
    // A model call that started after the first check, for example while the review was copied.
    expect(await recorder.misses(), `stale recording: a late model call of ${entry.id} has no recording`).toEqual([]);
  }

  expect(mockSession.unmocked, "SchemeServe calls with no mock").toEqual([]);
  expect(mockSession.outside, "requests outside loopback").toEqual([]);
});

// Expectation Source: the clock of the corpus entry (entry.json). The browser runs on that fixed date, so a default such
// as Start_Date "Today" gives the same answer on each day, and a baseline does not fail the next day.
test("When the person drops the submission of the entry, Then the page runs on the date of the entry clock, and time still moves", async ({ entry, ingestion, page }, testInfo) => {
  if (entry === undefined) throw new Error("No corpus entry.");
  await ingestion.openDrop(entry);
  await ingestion.dropSubmission(entry);

  const local = await page.evaluate(() => ({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, date: new Date().toLocaleDateString("en-CA") }));
  const first = await page.evaluate(() => Date.now());
  const later = await page.evaluate(() => new Promise<number>((resolve) => setTimeout(() => resolve(Date.now()), 200)));
  // The project runs the browser in UTC, so the local date that the UI reads is the date of the clock on each machine.
  expect(local).toEqual({ zone: "UTC", date: entry.clock.slice(0, 10) });
  expect(new Date(first).toISOString().slice(0, 10)).toBe(entry.clock.slice(0, 10));
  expect(first).toBeGreaterThanOrEqual(Date.parse(entry.clock));
  expect(later - first).toBeGreaterThanOrEqual(150);
  // The replayed run ends before the next test selects its recordings, so no call of this run takes a reply of the next.
  if (planOf(entry, testInfo).check === "signature") await ingestion.waitForRunEnd({ status: () => recorder.status(), ...RUN_END });
  else if (replayMode(testInfo)) await ingestion.waitForQuietCalls({ status: () => recorder.status(), ...QUIET });
});
