import { expect, test } from "../../fixtures/corpusFixtures";
import { isReplayRun, recorderClient } from "../../helpers/recorderClient";
import { QUIET } from "../../helpers/replayPlan";

// The strict mocks also catch a SchemeServe call after the last step of a test (review R1 of Task 26). The teardown of
// the mocks fixture throws with the URL, as Mono does. test.fail() marks the expected failure. If the teardown did not
// throw, Playwright would report "Expected to fail, but passed".

const LATE_CALL = "https://api.dev.schemeserve.com/cases/caserecords/990001/answers";

// In replay mode this spec selects no recordings, so it never takes a reply of a corpus entry (slice 5 Task 30).
test.beforeEach(async ({}, testInfo) => {
  if (isReplayRun(testInfo.config.metadata)) await recorderClient().select(null);
});

// Expectation Source: the strict mock rule of the spec. A call with no mock fails the test, at any time.
test("When a SchemeServe call with no mock comes after the transcript capture, Then the test fails", async ({ entry, ingestion, page }, testInfo) => {
  test.fail();
  if (entry === undefined) throw new Error("No corpus entry.");
  await ingestion.openDrop(entry);
  await ingestion.dropSubmission(entry);
  // The browser sends one late call that no mock answers. The router aborts it, so the fetch rejects in the page.
  const sent = await page.evaluate(async (url) => {
    try {
      await fetch(url);
      return "answered";
    } catch {
      return "aborted";
    }
  }, LATE_CALL);

  expect(sent).toBe("aborted");
  // The model calls of this run miss. They end before the next test selects its recordings (review N2 of Task 30).
  if (isReplayRun(testInfo.config.metadata)) {
    await ingestion.waitForQuietCalls({ status: () => recorderClient().status(), ...QUIET });
  }
});
