import type { NamedMock } from "./mocks";

// One corpus entry as the tests use it. helpers/corpus.ts reads it from disk. Only playwright.config.ts reads the corpus,
// so the specs, the fixtures, and the tasks import this type and no Node module.
export type CorpusEntry = {
  id: string;
  dir: string;
  name: string;
  schemeId: number;
  schemeName: string;
  submissionPath: string;
  // The fixed time of the browser, as an ISO time in UTC, from entry.json. The fixtures install it before the page loads.
  clock: string;
  mocks: NamedMock[];
};
