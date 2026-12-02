import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SYNTHETIC_CORPUS, readEntry } from "./corpus";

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
