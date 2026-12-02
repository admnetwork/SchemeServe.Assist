import { expect, test } from "../../fixtures/corpusFixtures";

// The replay tier (slice 5 spec "Assertions"). playwright.config.ts runs this spec once for each corpus entry, in the
// project of the entry. Task 26 asserts the transcript and the strict mocks. The e2e Worker refuses each model call, so
// the run stops after the extract-facts request. Tasks 28 to 30 add the replay of the model replies and the decision
// signature. The teardown of the mocks fixture also fails the test on a SchemeServe call with no mock.

// Expectation Source: transcript.txt of the corpus entry. Nic reviews each change to it (pnpm e2e:transcript).
// Expectation Source (mixed): the SchemeServe calls from the mocks/ of the entry, because every call must match a mock.
test("When the person drops the submission of the entry, Then the model gets the reviewed transcript", async ({ entry, ingestion, mockSession }) => {
  if (entry === undefined) throw new Error("No corpus entry.");
  await ingestion.openDrop(entry);
  const run = await ingestion.dropSubmission(entry);

  expect(run.transcript).toMatchSnapshot([entry.id, "transcript.txt"]);
  expect(mockSession.unmocked, "SchemeServe calls with no mock").toEqual([]);
  expect(mockSession.outside, "requests outside loopback").toEqual([]);
});
