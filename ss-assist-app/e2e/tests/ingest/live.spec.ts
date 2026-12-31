import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../../fixtures/corpusFixtures";
import { livePlanOf, readBaseline, readRecordings, readRunFolder, runVerdict, writeRunFile, RECORDINGS_FOLDER, type RunFile } from "../../helpers/live";
import { recorderClient } from "../../helpers/recorderClient";
import { liveReport } from "../../helpers/report";
import { diffSignatures, signatureOf, SignatureReadError, type Signature } from "../../helpers/signature";
import type { CallCounts } from "../../recorder/server";

// The live tier (slice 5 spec "Assertions", Task 29). Only `pnpm e2e:live <entry-id>` runs this spec: it sets record
// mode, looks up the keychain token, and gives the plan in the env (e2e/scripts/live-tier.mjs). Every other mode leaves
// this spec out (e2e/helpers/configParts.ts). The Worker sends each model call to Workers AI, and the recorder writes
// each call and its raw reply to <run folder>/recordings/. SchemeServe calls still go to the mocks of the entry.
// Each run is one test, in sequence. A run writes run.json and signature.json to its run folder, and is complete only
// when the review opened and each model call that started was recorded (e2e/helpers/live.ts). The last test reads the
// run folders and gives the report: the diff of each failed run, and the first model call whose reply differs between
// two runs. The count of the repaired texts is information only (spec decision 11).

const plan = livePlanOf(process.env);
const recorder = recorderClient();

// One model call can take more than 5 minutes, and a run makes several calls in sequence.
const RUN_TIMEOUT_MS = 30 * 60_000;
const SETTLE_TIMEOUT_MS = 25 * 60_000;

const runDir = (n: number): string => join(plan.dir, `run-${n}`);

for (const n of plan.runs) {
  // Expectation Source: baseline.json of the corpus entry. Nic approves it (pnpm e2e:baseline).
  test(`Run ${n}: When the person drops the submission of the entry, Then the decision signature equals the baseline`, async ({ entry, ingestion, mockSession }) => {
    test.setTimeout(RUN_TIMEOUT_MS);
    if (entry === undefined) throw new Error("No corpus entry.");
    const dir = runDir(n);
    // run.json keeps the counts and the error texts of the failed calls. No other file gets the texts, because a text can
    // hold case data.
    const file = (complete: boolean, reason: string | null, calls: CallCounts | null, failures: string[] = []): RunFile => ({
      version: 1,
      entry: entry.id,
      run: n,
      complete,
      reason,
      calls: calls === null ? null : { attempts: calls.attempts, recorded: calls.recorded, failed: calls.failed, stray: calls.stray },
      failures,
    });
    writeRunFile(dir, file(false, "the run did not end", null));
    await recorder.reset(n);

    let calls: CallCounts | null = null;
    let callsAfterCopy: CallCounts | null | undefined;
    let failures: string[] = [];
    let reviewOpen = false;
    let signature: Signature | null = null;
    try {
      await ingestion.openDrop(entry);
      await ingestion.dropSubmission(entry);
      const end = await ingestion.waitForRunEnd({ status: () => recorder.status(), timeoutMs: SETTLE_TIMEOUT_MS });
      ({ calls, reviewOpen } = end);
      failures = (await recorder.status().catch(() => null))?.failures ?? [];
      if (end.end === "ended") {
        try {
          signature = signatureOf(await ingestion.copyReview());
        } catch (error) {
          // The message of a SignatureReadError is fixed text. runVerdict names the fault.
          if (!(error instanceof SignatureReadError)) throw error;
        }
        // A call that started or ended during the copy makes the copy uncertain (review O6).
        callsAfterCopy = await recorder.status().catch(() => null);
      }
    } catch (error) {
      failures = (await recorder.status().catch(() => null))?.failures ?? failures;
      writeRunFile(dir, file(false, "the run stopped with an error. See the Playwright report", calls, failures));
      throw error;
    }

    let verdict = runVerdict({ calls, callsAfterCopy, reviewOpen, signature });
    if (mockSession.unmocked.length > 0 || mockSession.outside.length > 0) verdict = { complete: false, reason: "a request had no mock or left loopback" };
    writeRunFile(dir, file(verdict.complete, verdict.reason, calls, failures), signature ?? undefined);

    expect(verdict.reason, `run-${n} is incomplete, so it cannot be a baseline`).toBeNull();
    expect(mockSession.unmocked, "SchemeServe calls with no mock").toEqual([]);
    expect(mockSession.outside, "requests outside loopback").toEqual([]);
    const baseline = readBaseline(entry.dir);
    expect(baseline, `No baseline.json for ${entry.id}. Review the run folder, then run pnpm e2e:baseline ${entry.id} --from ${dir}`).not.toBeNull();
    if (baseline === null || signature === null) return;
    expect(diffSignatures(baseline, signature), `run-${n} differs from baseline.json of ${entry.id}`).toEqual([]);
  });
}

// Expectation Source: baseline.json of the corpus entry, and the run folders of this launch.
test("When each run of this launch has ended, Then each matches the baseline, and the report names the first model call that differs", async ({ entry }, testInfo) => {
  if (entry === undefined) throw new Error("No corpus entry.");
  const runs = plan.runs.map((n) => {
    const folder = readRunFolder(runDir(n));
    return { name: folder.name, complete: folder.run?.complete === true, reason: folder.run?.reason ?? "the run wrote no run.json", signature: folder.signature, recordings: folder.recordings };
  });
  const entryRecordings = readRecordings(join(entry.dir, RECORDINGS_FOLDER));
  const reference = entryRecordings.length === 0 ? undefined : { name: "the recordings of the entry", recordings: entryRecordings };
  const report = liveReport({ entryId: entry.id, baseline: readBaseline(entry.dir), runs, ...(reference === undefined ? {} : { reference }) });
  // The report goes next to the run folders, outside git, and to the Playwright report.
  writeFileSync(join(plan.dir, `report-run-${plan.runs[0]}-to-${plan.runs[plan.runs.length - 1]}.txt`), `${report.text}\n`);
  await testInfo.attach("live-report.txt", { body: report.text, contentType: "text/plain" });

  expect(report.passed, report.text).toBe(true);
});
