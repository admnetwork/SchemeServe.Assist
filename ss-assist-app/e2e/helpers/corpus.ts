import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CorpusEntry } from "./corpusEntry";
import type { MockFile } from "./mocks";

// The corpus loader of the e2e tests. Only playwright.config.ts imports it: it gives each entry its own project. Task 26
// reads the synthetic corpus only. Task 31 adds the real corpus in inputs/, behind ASSIST_E2E_CORPUS.

export const SYNTHETIC_CORPUS = fileURLToPath(new URL("../corpus", import.meta.url));

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readEntry(dir: string): CorpusEntry {
  const entry = readJson(join(dir, "entry.json")) as { id: string; name: string; schemeId: number; schemeName: string; clock?: unknown };
  // A whole UTC time, so that the date of the page is the same on each machine and each day.
  if (typeof entry.clock !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(entry.clock) || Number.isNaN(Date.parse(entry.clock))) {
    throw new Error(`The entry.json of ${dir} needs a clock as a UTC time, such as 2026-01-15T09:00:00Z.`);
  }
  const clock = entry.clock;
  const mocksDir = join(dir, "mocks");
  // A stable order, so that "the mock listed first wins" means the same in each run.
  const mocks = readdirSync(mocksDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ name: `mocks/${name}`, file: readJson(join(mocksDir, name)) as MockFile }));
  return { id: entry.id, dir, name: entry.name, schemeId: entry.schemeId, schemeName: entry.schemeName, submissionPath: join(dir, "submission.pdf"), mocks, clock };
}

export function syntheticEntries(): CorpusEntry[] {
  return readdirSync(SYNTHETIC_CORPUS, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .sort()
    .map((name) => readEntry(join(SYNTHETIC_CORPUS, name)));
}
