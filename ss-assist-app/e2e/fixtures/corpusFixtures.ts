import { test as base } from "@playwright/test";
import { signInMocks } from "../data/signIn";
import type { CorpusEntry } from "../helpers/corpus";
import { applyMocks, type MockSession } from "../helpers/mocks";
import { Ingestion } from "../tasks/ingest/ingestion";

// The strict mocks of one test. failure rejects with the report at the first SchemeServe call with no mock, or at the
// first request outside loopback, so the task can stop at once and name the URL.
export type StrictMocks = MockSession & { failure: Promise<never> };

/**
 * The fixtures of the ingestion specs. Set the corpus entry per spec with test.use({ entry }). The mocks of the entry and
 * of the sign-in serve every SchemeServe call of the browser context.
 */
export const test = base.extend<{ entry: CorpusEntry; mockSession: StrictMocks; ingestion: Ingestion }>({
  // Set per spec with test.use({ entry }).
  entry: [undefined as unknown as CorpusEntry, { option: true }],

  mockSession: async ({ context, entry }, use) => {
    let reject: (error: Error) => void = () => {};
    const failure = new Promise<never>((_resolve, fail) => {
      reject = fail;
    });
    // The task reads the rejection in a race. Mark it handled, so a test that does not race has no unhandled rejection.
    failure.catch(() => {});
    const session = await applyMocks(context, [...signInMocks(), ...entry.mocks], (report) => reject(new Error(report)));
    await use(Object.assign(session, { failure }));
  },

  ingestion: async ({ page, mockSession }, use) => {
    await use(new Ingestion(page, mockSession.failure));
  },
});

export { expect } from "@playwright/test";
