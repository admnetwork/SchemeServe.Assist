import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SYNTHETIC_CORPUS, corpusEntries, readEntry } from "./corpus";

// The clock of a corpus entry (second live run, 2026-12-02: the body held Start_Date = the date of the run, so each
// baseline failed the next day). entry.json gives a fixed time, and the fixtures run the browser on it.

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function copyOfPresentation(change: (entry: Record<string, unknown>) => void): string {
  const dir = join(mkdtempSync(join(tmpdir(), "assist-corpus-")), "presentation");
  folders.push(dir);
  cpSync(join(SYNTHETIC_CORPUS, "presentation"), dir, { recursive: true });
  const path = join(dir, "entry.json");
  const entry = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  change(entry);
  writeFileSync(path, JSON.stringify(entry));
  return dir;
}

describe("the clock of a corpus entry", () => {
  it("gives the fixed synthetic time of the presentation entry", () => {
    expect(readEntry(join(SYNTHETIC_CORPUS, "presentation")).clock).toBe("2026-01-15T09:00:00Z");
  });

  it("refuses an entry with no clock, or a clock that is not a UTC time", () => {
    expect(() => readEntry(copyOfPresentation((entry) => delete entry.clock))).toThrow(/clock/);
    expect(() => readEntry(copyOfPresentation((entry) => (entry.clock = "15 January 2026")))).toThrow(/clock/);
  });

  it("refuses a clock that is not a real time, such as 30 February or 24:00", () => {
    expect(() => readEntry(copyOfPresentation((entry) => (entry.clock = "2026-02-30T09:00:00Z")))).toThrow(/clock/);
    expect(() => readEntry(copyOfPresentation((entry) => (entry.clock = "2026-01-15T24:00:00Z")))).toThrow(/clock/);
  });
});

// The baseline and the recordings of a corpus entry (slice 5 Task 30). The replay spec checks the signature against the
// baseline, and selects the recordings folder of its entry at the recorder. An entry with no recording file has none.
describe("the baseline and the recordings of a corpus entry", () => {
  it("gives the baseline and the recordings folder of the presentation entry", () => {
    const dir = join(SYNTHETIC_CORPUS, "presentation");
    const entry = readEntry(dir);
    expect(entry.recordings).toBe(join(dir, "recordings"));
    expect(entry.baseline).toEqual(JSON.parse(readFileSync(join(dir, "baseline.json"), "utf8")));
  });

  it("gives null for an entry with no baseline.json, and for no recordings folder or an empty one", () => {
    const dir = copyOfPresentation(() => {});
    rmSync(join(dir, "baseline.json"), { force: true });
    rmSync(join(dir, "recordings"), { recursive: true, force: true });
    expect(readEntry(dir)).toMatchObject({ baseline: null, recordings: null });
    mkdirSync(join(dir, "recordings"));
    writeFileSync(join(dir, "recordings", "notes.txt"), "not a recording");
    expect(readEntry(dir).recordings).toBeNull();
  });
});

// The real corpus (slice 5 Task 31). ASSIST_E2E_CORPUS turns it on. It is in inputs/ of the primary checkout.
describe("the submission of a corpus entry", () => {
  it("can be a Word file", () => {
    const dir = copyOfPresentation(() => {});
    expect(readEntry(dir).submissionPath).toBe(join(dir, "submission.pdf"));
    rmSync(join(dir, "submission.pdf"));
    expect(() => readEntry(dir)).toThrow(/has no submission\.pdf or submission\.docx/);
    writeFileSync(join(dir, "submission.docx"), "synthetic");
    expect(readEntry(dir).submissionPath).toBe(join(dir, "submission.docx"));
  });

  it("must be one file", () => {
    const dir = copyOfPresentation(() => {});
    writeFileSync(join(dir, "submission.docx"), "synthetic");
    expect(() => readEntry(dir)).toThrow(/submission\.pdf and submission\.docx.*one/);
  });
});

describe("the corpora of a run", () => {
  function realCorpus(id: string, change: (entry: Record<string, unknown>) => void = () => {}): string {
    const dir = copyOfPresentation((entry) => {
      entry.id = id;
      change(entry);
    });
    const root = mkdtempSync(join(tmpdir(), "assist-real-"));
    folders.push(root);
    cpSync(dir, join(root, id), { recursive: true });
    return root;
  }
  const real = { ASSIST_E2E_CORPUS: "synthetic,real" };

  it("reads the synthetic corpus only by default, and does not ask for inputs/", () => {
    let asked = 0;
    const entries = corpusEntries({}, () => {
      asked += 1;
      return "/nowhere";
    });
    expect(entries.map((entry) => entry.id)).toContain("presentation");
    expect(entries.every((entry) => entry.corpus === "synthetic")).toBe(true);
    expect(asked).toBe(0);
  });

  it("adds the entries of the real corpus after the synthetic ones", () => {
    const root = realCorpus("case-1");
    const entries = corpusEntries(real, () => root);
    expect(entries.at(-1)).toMatchObject({ id: "case-1", corpus: "real", dir: join(root, "case-1") });
    expect(entries[0]?.corpus).toBe("synthetic");
    expect(corpusEntries({ ASSIST_E2E_CORPUS: "real" }, () => root).map((entry) => entry.id)).toEqual(["case-1"]);
  });

  it("refuses an unknown corpus, a missing or empty real corpus, and an id of both corpora", () => {
    expect(() => corpusEntries({ ASSIST_E2E_CORPUS: "all" }, () => "/nowhere")).toThrow(/ASSIST_E2E_CORPUS/);
    expect(() => corpusEntries(real, () => "/nowhere/e2e-corpus")).toThrow(/\/nowhere\/e2e-corpus.*pnpm e2e:capture/);
    const empty = mkdtempSync(join(tmpdir(), "assist-real-"));
    folders.push(empty);
    expect(() => corpusEntries(real, () => empty)).toThrow(/pnpm e2e:capture/);
    expect(() => corpusEntries(real, () => realCorpus("presentation"))).toThrow(/presentation.*both corpora/);
  });

  it("names the missing file or the wrong field of an entry, with no value of the file", () => {
    const at = (root: string) => () => corpusEntries({ ASSIST_E2E_CORPUS: "real" }, () => root);
    for (const file of ["entry.json", "submission.pdf", "mocks"]) {
      const root = realCorpus("case-1");
      rmSync(join(root, "case-1", file), { recursive: true });
      expect(at(root), file).toThrow(new RegExp(`case-1 has no ${file.replace(".", "\\.")}`));
    }
    expect(at(realCorpus("case-1", (entry) => (entry.id = "synthetic-other")))).toThrow(/id/);
    expect(at(realCorpus("case-1", (entry) => (entry.schemeId = "synthetic-value")))).toThrow(/schemeId/);
    expect(at(realCorpus("case-1", (entry) => delete entry.schemeName))).toThrow(/schemeName/);
    const broken = realCorpus("case-1");
    writeFileSync(join(broken, "case-1", "entry.json"), "{ synthetic-value");
    expect(at(broken)).toThrow(/entry\.json.*not valid JSON/);
    expect(at(broken)).not.toThrow(/synthetic-value/);
  });
});
