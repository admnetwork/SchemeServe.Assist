import type { NamedMock } from "./mocks";
import type { Signature } from "./signature";

// One corpus entry as the tests use it. helpers/corpus.ts reads it from disk. Only playwright.config.ts reads the corpus,
// so the specs, the fixtures, and the tasks import this type and no Node module.
export type CorpusEntry = {
  // A real entry is in inputs/ and holds case data (slice 5 Task 31).
  corpus: "synthetic" | "real";
  id: string;
  dir: string;
  name: string;
  schemeId: number;
  schemeName: string;
  submissionPath: string;
  // The fixed time of the browser, as an ISO time in UTC, from entry.json. The fixtures install it before the page loads.
  clock: string;
  mocks: NamedMock[];
  // The recordings folder of the entry, or null when it holds no recording file (slice 5 Task 30).
  recordings: string | null;
  // The signature that Nic approved (baseline.json), or null when the entry has none.
  baseline: Signature | null;
};
