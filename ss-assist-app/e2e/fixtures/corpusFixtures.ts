import { test as base } from "@playwright/test";
import { signInMocks } from "../data/signIn";
import type { CorpusEntry } from "../helpers/corpusEntry";
import { applyMocks, assertAllMocked, unusedMocks, type MockSession } from "../helpers/mocks";
import { Ingestion } from "../tasks/ingest/ingestion";

// The strict mocks of one test. failure rejects with the report at the first SchemeServe call with no mock, or at the
// first request outside loopback, so the task can stop at once and name the URL.
export type StrictMocks = MockSession & { failure: Promise<never> };

/**
 * The fixtures of the ingestion specs. playwright.config.ts gives each corpus entry its own project, with the entry as
 * the `entry` option. The mocks of the entry and of the sign-in serve every SchemeServe call of the browser context.
 * At teardown, a SchemeServe call with no mock or a request outside loopback fails the test, as in Mono. Also a call
 * after the last step of the test.
 */
export const test = base.extend<{ entry: CorpusEntry | undefined; mockSession: StrictMocks; ingestion: Ingestion }>({
  // Set by the project of the entry in playwright.config.ts, or per spec with test.use({ entry }).
  entry: [undefined, { option: true }],

  mockSession: async ({ context, entry }, use, testInfo) => {
    if (entry === undefined) throw new Error("No corpus entry. Set it with test.use({ entry }) or run the spec in the project of an entry.");
    let reject: (error: Error) => void = () => {};
    const failure = new Promise<never>((_resolve, fail) => {
      reject = fail;
    });
    // The task reads the rejection in a race. Mark it handled, so a test that does not race has no unhandled rejection.
    failure.catch(() => {});
    const mocks = [...signInMocks(), ...entry.mocks];
    const session = await applyMocks(context, mocks, (report) => reject(new Error(report)));
    await use(Object.assign(session, { failure }));
    // An unused mock is a warning only: a later task can use it, and a run that stops early uses fewer mocks.
    const unused = unusedMocks(mocks, session);
    if (unused.length > 0) {
      const description = `Mocks that no call used: ${unused.join(", ")}`;
      console.warn(`e2e mocks: ${description}`);
      testInfo.annotations.push({ type: "warning", description });
    }
    assertAllMocked(session);
  },

  // The browser runs on the clock of the entry, so a date default such as Start_Date "Today" gives the same answer on
  // each day. install fakes Date, the timers, and performance from that time. resume lets the fake time move with the
  // real time, so the timers, the retry waits of src/client/retry.ts (Date.now), and the vision limit
  // (VISION_CALL_LIMIT_MS, a setTimeout) still work. setFixedTime would stop Date.now, and a wait on Date.now would
  // never end. A run of minutes stays on the same date. The clock goes in before the first page load.
  ingestion: async ({ page, mockSession, entry }, use) => {
    if (entry === undefined) throw new Error("No corpus entry.");
    await page.clock.install({ time: entry.clock });
    await page.clock.resume();
    await use(new Ingestion(page, mockSession.failure));
  },
});

export { expect } from "@playwright/test";
