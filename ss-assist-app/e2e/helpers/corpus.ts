import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MockFile } from "./mocks";

// The corpus loader of the e2e tests. Task 26 reads the synthetic corpus only. Task 31 adds the real corpus in inputs/,
// behind ASSIST_E2E_CORPUS.

export type CorpusEntry = {
  id: string;
  dir: string;
  name: string;
  schemeId: number;
  schemeName: string;
  submissionPath: string;
  mocks: MockFile[];
};

export const SYNTHETIC_CORPUS = fileURLToPath(new URL("../corpus", import.meta.url));

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readEntry(dir: string): CorpusEntry {
  const entry = readJson(join(dir, "entry.json")) as { id: string; name: string; schemeId: number; schemeName: string };
  const mocksDir = join(dir, "mocks");
  // A stable order, so that "the mock listed first wins" means the same in each run.
  const mocks = readdirSync(mocksDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => readJson(join(mocksDir, name)) as MockFile);
  return { id: entry.id, dir, name: entry.name, schemeId: entry.schemeId, schemeName: entry.schemeName, submissionPath: join(dir, "submission.pdf"), mocks };
}

export function syntheticEntries(): CorpusEntry[] {
  return readdirSync(SYNTHETIC_CORPUS, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .sort()
    .map((name) => readEntry(join(SYNTHETIC_CORPUS, name)));
}
