import { expect, test } from "../../fixtures/corpusFixtures";
import { syntheticEntries } from "../../helpers/corpus";

// The replay tier (slice 5 spec "Assertions"). Task 26 asserts the transcript and the strict mocks. The e2e Worker
// refuses each model call, so the run stops after the extract-facts request. Tasks 28 to 30 add the replay of the model
// replies and the decision signature.

for (const entry of syntheticEntries()) {
  test.describe(entry.id, () => {
    test.use({ entry });

    // Expectation Source: transcript.txt of the corpus entry. Nic reviews each change to it (pnpm e2e:transcript).
    // Expectation Source (mixed): the SchemeServe calls from the mocks/ of the entry, because every call must match a mock.
    test(`When the person drops the submission of ${entry.id}, Then the model gets the reviewed transcript`, async ({ ingestion, mockSession }) => {
      const run = await ingestion.dropSubmission(entry);

      expect(run.transcript).toMatchSnapshot([entry.id, "transcript.txt"]);
      expect(mockSession.unmocked, "SchemeServe calls with no mock").toEqual([]);
      expect(mockSession.outside, "requests outside loopback").toEqual([]);
    });
  });
}
