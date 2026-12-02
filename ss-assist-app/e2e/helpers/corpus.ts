import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CorpusEntry } from "./corpusEntry";
import { RECORDINGS_FOLDER, readBaseline } from "./live";
import type { MockFile } from "./mocks";

// The corpus loader of the e2e tests. Only playwright.config.ts imports it: it gives each entry its own project. Task 26
// reads the synthetic corpus only. Task 31 adds the real corpus in inputs/, behind ASSIST_E2E_CORPUS.

export const SYNTHETIC_CORPUS = fileURLToPath(new URL("../corpus", import.meta.url));

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readEntry(dir: string): CorpusEntry {
  const entry = readJson(join(dir, "entry.json")) as { id: string; name: string; schemeId: number; schemeName: string; clock?: unknown };
  // A whole UTC time, so that the date of the page is the same on each machine and each day. Date.parse accepts a time
  // that does not exist, such as 2026-02-30T09:00:00Z or T24:00:00Z, so the time must also give itself back.
  const real = (clock: string): boolean => !Number.isNaN(Date.parse(clock)) && new Date(clock).toISOString() === clock.replace("Z", ".000Z");
  if (typeof entry.clock !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(entry.clock) || !real(entry.clock)) {
    throw new Error(`The entry.json of ${dir} needs a clock as a UTC time, such as 2026-01-15T09:00:00Z.`);
  }
  const clock = entry.clock;
  const mocksDir = join(dir, "mocks");
  // A stable order, so that "the mock listed first wins" means the same in each run.
  const mocks = readdirSync(mocksDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ name: `mocks/${name}`, file: readJson(join(mocksDir, name)) as MockFile }));
  return { id: entry.id, dir, name: entry.name, schemeId: entry.schemeId, schemeName: entry.schemeName, submissionPath: join(dir, "submission.pdf"), mocks, clock, recordings: recordingsOf(dir), baseline: readBaseline(dir) };
}

// The recordings folder of an entry when it holds a recording file (slice 5 Task 30). The replay tier runs the entry with
// these recordings, and checks the signature against baseline.json.
function recordingsOf(dir: string): string | null {
  const recordings = join(dir, RECORDINGS_FOLDER);
  return existsSync(recordings) && readdirSync(recordings).some((name) => name.endsWith(".json")) ? recordings : null;
}

export function syntheticEntries(): CorpusEntry[] {
  return readdirSync(SYNTHETIC_CORPUS, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .sort()
    .map((name) => readEntry(join(SYNTHETIC_CORPUS, name)));
}
