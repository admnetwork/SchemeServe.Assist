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

// Expectation Source: the clock of the corpus entry (entry.json). The browser runs on that fixed date, so a default such
// as Start_Date "Today" gives the same answer on each day, and a baseline does not fail the next day.
test("When the person drops the submission of the entry, Then the page runs on the date of the entry clock, and time still moves", async ({ entry, ingestion, page }) => {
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
});
