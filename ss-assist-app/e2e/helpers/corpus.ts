import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bothCorporaText, corporaOf, gitCommonDirOf, realCorpusDirOf } from "../scripts/corpus-dirs.mjs";
import type { CorpusEntry } from "./corpusEntry";
import { RECORDINGS_FOLDER, readBaseline } from "./live";
import type { MockFile } from "./mocks";

// The corpus loader of the e2e tests. Only playwright.config.ts imports it: it gives each entry its own project. It
// reads the synthetic corpus, and the real corpus in inputs/ only when ASSIST_E2E_CORPUS includes real (Task 31). A
// person writes the entry.json of a real entry, so a fault gives the file and the field, but never a value.

export const SYNTHETIC_CORPUS = fileURLToPath(new URL("../corpus", import.meta.url));

// The message of JSON.parse holds a part of the text, so this error gives the path only.
function readJson(path: string): unknown {
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON.`);
  }
}

// The submission of an entry is one PDF or one Word file.
const SUBMISSIONS = ["submission.pdf", "submission.docx"];

export function readEntry(dir: string, corpus: CorpusEntry["corpus"] = "synthetic"): CorpusEntry {
  const missing = (file: string): Error => new Error(`The corpus entry ${basename(dir)} has no ${file} in ${dir}.`);
  for (const file of ["entry.json", "mocks"]) if (!existsSync(join(dir, file))) throw missing(file);
  const [submission, second] = SUBMISSIONS.filter((file) => existsSync(join(dir, file)));
  if (submission === undefined) throw missing(SUBMISSIONS.join(" or "));
  if (second !== undefined) throw new Error(`The corpus entry ${basename(dir)} has ${submission} and ${second} in ${dir}. Keep one.`);
  const entry = readJson(join(dir, "entry.json")) as { id: string; name: string; schemeId: number; schemeName: string; clock?: unknown };
  const wrong = (field: string, need: string): Error => new Error(`The ${field} in the entry.json of ${dir} must be ${need}.`);
  if (entry.id !== basename(dir)) throw wrong("id", "the name of the folder");
  if (!Number.isInteger(entry.schemeId)) throw wrong("schemeId", "a whole number");
  if (typeof entry.schemeName !== "string" || entry.schemeName === "") throw wrong("schemeName", "the full name of the scheme");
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
  return { corpus, id: entry.id, dir, name: entry.name, schemeId: entry.schemeId, schemeName: entry.schemeName, submissionPath: join(dir, submission), mocks, clock, recordings: recordingsOf(dir), baseline: readBaseline(dir) };
}

// The recordings folder of an entry when it holds a recording file (slice 5 Task 30). The replay tier runs the entry with
// these recordings, and checks the signature against baseline.json.
function recordingsOf(dir: string): string | null {
  const recordings = join(dir, RECORDINGS_FOLDER);
  return existsSync(recordings) && readdirSync(recordings).some((name) => name.endsWith(".json")) ? recordings : null;
}

function entriesIn(dir: string, corpus: CorpusEntry["corpus"]): CorpusEntry[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .sort()
    .map((name) => readEntry(join(dir, name), corpus));
}

function realEntries(dir: string): CorpusEntry[] {
  const entries = existsSync(dir) ? entriesIn(dir, "real") : [];
  if (entries.length === 0) throw new Error(`ASSIST_E2E_CORPUS includes real, but ${dir} holds no entry. Capture one with pnpm e2e:capture <entry-id> --env <dev|labs|beta>.`);
  return entries;
}

// The entries of the corpora of ASSIST_E2E_CORPUS, the synthetic ones first. realDir runs only for the real corpus.
export function corpusEntries(
  env: Record<string, string | undefined>,
  realDir: () => string = () => realCorpusDirOf(gitCommonDirOf(fileURLToPath(new URL("../..", import.meta.url)))),
): CorpusEntry[] {
  const entries = corporaOf(env).flatMap((corpus) => (corpus === "real" ? realEntries(realDir()) : entriesIn(SYNTHETIC_CORPUS, "synthetic")));
  const synthetic = new Set(entries.filter((entry) => entry.corpus === "synthetic").map((entry) => entry.id));
  const both = entries.find((entry) => entry.corpus === "real" && synthetic.has(entry.id));
  if (both !== undefined) throw new Error(bothCorporaText(both.id));
  return entries;
}
