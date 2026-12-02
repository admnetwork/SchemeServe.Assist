import { expect, test } from "../../fixtures/corpusFixtures";

// The strict mocks also catch a SchemeServe call after the last step of a test (review R1 of Task 26). The teardown of
// the mocks fixture throws with the URL, as Mono does. test.fail() marks the expected failure. If the teardown did not
// throw, Playwright would report "Expected to fail, but passed".

const LATE_CALL = "https://api.dev.schemeserve.com/cases/caserecords/990001/answers";

// Expectation Source: the strict mock rule of the spec. A call with no mock fails the test, at any time.
test("When a SchemeServe call with no mock comes after the transcript capture, Then the test fails", async ({ entry, ingestion, page }) => {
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
});
