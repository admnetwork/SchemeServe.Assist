import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mainLive, parseLiveArgs, type LiveDeps } from "./live-tier.mjs";
import { matchingRun, updateRecordings } from "./update-recordings.mjs";

// The recording update of the replay tier (slice 5 Task 30, spec "Recording and replay", step 5). A recording update
// comes only from a complete live run whose signature matches the baseline of the entry. The update copies the
// recordings of the first such run into <entry>/recordings/. A run that does not match updates nothing, and with no
// matching run no file changes. The tests use synthetic run folders and inject the keychain lookup and the child runner.

const TOKEN = "fake-token-for-test-only";
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-update-recordings-"));
  folders.push(path);
  return path;
}

const BASELINE = { decisions: [], done: [{ kind: "misfit", name: "ERN_Exempt", value: "Yes", source: "clef", answers: [] }], decided: [], body: [], mapped: [], issues: [], unused: [], notRead: [], visionPages: [], drops: [], merged: 0, failedUnits: [], info: { repairedTexts: 0 } };
const OTHER = { ...BASELINE, done: [{ kind: "misfit", name: "ERN_Exempt", value: "No", source: "clef", answers: [] }] };

function recording(kind: string, hash: string, reply: string): Record<string, unknown> {
  return { version: 1, key: { kind, hash, id: `${kind}||${hash}` }, parts: {}, sequence: 1, request: { model: "m", inputs: {} }, reply: { text: reply } };
}

type RunSpec = { complete?: boolean; entry?: string; signature?: unknown; recordings?: Record<string, unknown>[]; recorded?: number; runJson?: boolean };

// A run folder as the live tier writes it: run.json, signature.json, and recordings/.
function writeRun(runsDir: string, n: number, spec: RunSpec = {}): string {
  const dir = join(runsDir, `run-${n}`);
  mkdirSync(join(dir, "recordings"), { recursive: true });
  const recordings = spec.recordings ?? [recording("extract-facts", `${n}a`, `run ${n} extract`), recording("map-submission", `${n}b`, `run ${n} map`)];
  recordings.forEach((file, index) => writeFileSync(join(dir, "recordings", `call-${index + 1}.json`), JSON.stringify(file)));
  const complete = spec.complete ?? true;
  const recorded = spec.recorded ?? recordings.length;
  if (spec.runJson !== false) {
    writeFileSync(
      join(dir, "run.json"),
      JSON.stringify({ version: 1, entry: spec.entry ?? "presentation", run: n, complete, reason: complete ? null : "1 model call failed and recorded nothing", calls: { attempts: recorded, recorded, failed: 0, stray: 0 }, failures: [] }),
    );
  }
  if (spec.signature !== null) writeFileSync(join(dir, "signature.json"), JSON.stringify(spec.signature ?? BASELINE));
  return dir;
}

// A corpus with the presentation entry and its baseline.
function corpus(baseline: unknown = BASELINE): string {
  const corpusDir = join(folder(), "corpus");
  mkdirSync(join(corpusDir, "presentation"), { recursive: true });
  writeFileSync(join(corpusDir, "presentation", "entry.json"), JSON.stringify({ id: "presentation", liveRuns: 3 }));
  if (baseline !== null) writeFileSync(join(corpusDir, "presentation", "baseline.json"), JSON.stringify(baseline));
  return corpusDir;
}

// The name, the content, and the time of each file below a folder, so that a test can prove that nothing changed.
function snapshot(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .sort()
    .map((name) => {
      const path = join(dir, name);
      const stat = statSync(path);
      return stat.isDirectory() ? `${name}/` : `${name} ${stat.mtimeMs} ${readFileSync(path, "utf8")}`;
    });
}

function recordingsOf(corpusDir: string): string[] {
  const dir = join(corpusDir, "presentation", "recordings");
  return readdirSync(dir).sort().map((name) => readFileSync(join(dir, name), "utf8"));
}

describe("matchingRun", () => {
  it("takes the first complete run, in the order of the run numbers, whose signature equals the baseline", () => {
    const runsDir = folder();
    writeRun(runsDir, 2, { complete: false });
    writeRun(runsDir, 3, { signature: OTHER });
    writeRun(runsDir, 10);
    writeRun(runsDir, 9);
    const result = matchingRun({ entryId: "presentation", runsDir, baseline: BASELINE });
    expect(result.run).toBe(join(runsDir, "run-9"));
    expect(result.rejected.map((item) => item.name)).toEqual(["run-2", "run-3"]);
    expect(result.rejected[0]?.reason).toMatch(/incomplete/);
    expect(result.rejected[1]?.reason).toMatch(/signature differs from baseline\.json/);
  });

  it("ignores the info of a signature, as diffSignatures does", () => {
    const runsDir = folder();
    writeRun(runsDir, 1, { signature: { ...BASELINE, info: { repairedTexts: 3 } } });
    expect(matchingRun({ entryId: "presentation", runsDir, baseline: BASELINE }).run).toBe(join(runsDir, "run-1"));
  });

  it("refuses a run of another entry, a run with no run.json or no signature, and a run whose recordings do not match its count", () => {
    const runsDir = folder();
    writeRun(runsDir, 1, { entry: "other" });
    writeRun(runsDir, 2, { runJson: false });
    writeRun(runsDir, 3, { signature: null });
    writeRun(runsDir, 4, { recorded: 3 });
    writeRun(runsDir, 5, { recordings: [] , recorded: 0 });
    writeRun(runsDir, 6, { recordings: [{ version: 2 }] , recorded: 1 });
    const result = matchingRun({ entryId: "presentation", runsDir, baseline: BASELINE });
    expect(result.run).toBeNull();
    expect(result.rejected.map((item) => `${item.name}: ${item.reason}`)).toEqual([
      expect.stringMatching(/^run-1: .*run of other/),
      expect.stringMatching(/^run-2: .*no run\.json/),
      expect.stringMatching(/^run-3: .*no signature\.json/),
      expect.stringMatching(/^run-4: .*2 recordings.*3 recorded calls/),
      expect.stringMatching(/^run-5: .*no recording/),
      expect.stringMatching(/^run-6: .*not a recording of version 1/),
    ]);
  });

  it("looks only at the runs that it is given, such as the runs of one launch", () => {
    const runsDir = folder();
    writeRun(runsDir, 1);
    writeRun(runsDir, 4, { signature: OTHER });
    writeRun(runsDir, 5);
    expect(matchingRun({ entryId: "presentation", runsDir, baseline: BASELINE, runs: [4, 5, 6] }).run).toBe(join(runsDir, "run-5"));
    expect(matchingRun({ entryId: "presentation", runsDir, baseline: BASELINE, runs: [4, 6] }).rejected.map((item) => item.name)).toEqual(["run-4", "run-6"]);
  });
});

describe("updateRecordings", () => {
  it("copies the recordings of the first matching run into recordings/ of the entry, and replaces the old ones", () => {
    const corpusDir = corpus();
    const old = join(corpusDir, "presentation", "recordings");
    mkdirSync(old);
    writeFileSync(join(old, "stale.json"), "{}");
    const runsDir = folder();
    writeRun(runsDir, 1, { signature: OTHER });
    writeRun(runsDir, 2);
    writeRun(runsDir, 3);
    const result = updateRecordings({ entryId: "presentation", corpusDir, runsDir });
    expect(result.from).toBe(join(runsDir, "run-2"));
    expect(readdirSync(old).sort()).toEqual(["call-1.json", "call-2.json"]);
    expect(recordingsOf(corpusDir).join("\n")).toContain("run 2 extract");
    expect(readdirSync(join(corpusDir, "presentation")).sort()).toEqual(["baseline.json", "entry.json", "recordings"]);
  });

  it("keeps the old recordings when the new folder cannot take their place (review O1)", () => {
    const corpusDir = corpus();
    const old = join(corpusDir, "presentation", "recordings");
    mkdirSync(old);
    writeFileSync(join(old, "kept.json"), "{}");
    const runsDir = folder();
    writeRun(runsDir, 1);
    const moves: string[] = [];
    const fs = {
      renameSync: (from: string, to: string) => {
        moves.push(`${from} -> ${to}`);
        if (to === old && moves.length === 2) throw new Error("synthetic rename failure");
        renameSync(from, to);
      },
    };
    expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir, fs })).toThrow(/synthetic rename failure/);
    expect(readdirSync(old)).toEqual(["kept.json"]);
    expect(readdirSync(join(corpusDir, "presentation")).sort()).toEqual(["baseline.json", "entry.json", "recordings"]);
  });

  it("moves the old recordings back first when an earlier update stopped between its two moves", () => {
    for (const matches of [false, true]) {
      const corpusDir = corpus();
      const entryDir = join(corpusDir, "presentation");
      mkdirSync(join(entryDir, ".recordings-previous"));
      writeFileSync(join(entryDir, ".recordings-previous", "kept.json"), "{}");
      const runsDir = folder();
      writeRun(runsDir, 1, matches ? {} : { signature: OTHER });
      const fs = {
        renameSync: (from: string, to: string) => {
          if (from.endsWith("-next")) throw new Error("synthetic rename failure");
          renameSync(from, to);
        },
      };
      expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir, fs })).toThrow(matches ? /synthetic rename failure/ : /No run matches/);
      expect(readdirSync(join(entryDir, "recordings"))).toEqual(["kept.json"]);
      expect(readdirSync(entryDir).sort()).toEqual(["baseline.json", "entry.json", "recordings"]);
    }
  });

  it("changes no file when no run matches, and names the reason of each run", () => {
    const corpusDir = corpus();
    const old = join(corpusDir, "presentation", "recordings");
    mkdirSync(old);
    writeFileSync(join(old, "kept.json"), "{}");
    const runsDir = folder();
    writeRun(runsDir, 1, { signature: OTHER });
    writeRun(runsDir, 2, { complete: false });
    const before = snapshot(corpusDir);
    expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir })).toThrow(/No run matches the baseline.*run-1: .*signature differs.*run-2: .*incomplete/s);
    expect(snapshot(corpusDir)).toEqual(before);
  });

  it("refuses an entry with no baseline, and an unknown entry, and changes no file", () => {
    const runsDir = folder();
    writeRun(runsDir, 1);
    const corpusDir = corpus(null);
    const before = snapshot(corpusDir);
    expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir })).toThrow(/no baseline\.json/);
    expect(() => updateRecordings({ entryId: "missing", corpusDir, runsDir })).toThrow(/No corpus entry missing/);
    expect(snapshot(corpusDir)).toEqual(before);
  });

  it("refuses a runs folder with no run folder", () => {
    const corpusDir = corpus();
    expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir: folder() })).toThrow(/No run folder/);
    expect(() => updateRecordings({ entryId: "presentation", corpusDir, runsDir: join(folder(), "missing") })).toThrow(/No run folder/);
  });
});

describe("parseLiveArgs with --update-recordings", () => {
  it("reads --update-recordings, with or without --from-runs", () => {
    expect(parseLiveArgs(["presentation", "--update-recordings"])).toEqual({ entryId: "presentation", runs: undefined, update: { fromRuns: undefined } });
    expect(parseLiveArgs(["presentation", "--update-recordings", "--from-runs", "/runs/presentation"])).toEqual({ entryId: "presentation", runs: undefined, update: { fromRuns: "/runs/presentation" } });
    expect(parseLiveArgs(["presentation", "--runs", "2", "--update-recordings"])).toEqual({ entryId: "presentation", runs: 2, update: { fromRuns: undefined } });
  });

  it("refuses --from-runs without --update-recordings, --from-runs with --runs, and --from-runs with no folder", () => {
    for (const args of [
      ["presentation", "--from-runs", "/runs"],
      ["presentation", "--update-recordings", "--from-runs", "/runs", "--runs", "2"],
      ["presentation", "--update-recordings", "--from-runs"],
    ]) {
      expect(() => parseLiveArgs(args), args.join(" ")).toThrow(/Usage: pnpm e2e:live <entry-id>/);
    }
  });
});

type Call = { command: string; args: string[]; env: Record<string, string | undefined> };

// The deps of mainLive: a primary checkout with inputs/, the corpus, and a child runner that writes the run folders of a
// fake live launch.
function liveDeps(args: string[], writeRuns?: (dir: string) => void, playwrightExit = 0): { deps: LiveDeps; calls: Call[]; errors: string[]; logs: string[]; lookups: number[]; corpusDir: string; root: string } {
  const root = folder();
  mkdirSync(join(root, ".git"));
  mkdirSync(join(root, "inputs"));
  const packageDir = join(root, "ss-assist-app");
  const corpusDir = join(packageDir, "e2e", "corpus");
  mkdirSync(join(corpusDir, "presentation"), { recursive: true });
  writeFileSync(join(corpusDir, "presentation", "entry.json"), JSON.stringify({ id: "presentation", liveRuns: 3 }));
  writeFileSync(join(corpusDir, "presentation", "baseline.json"), JSON.stringify(BASELINE));
  const calls: Call[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  const lookups: number[] = [];
  const deps: LiveDeps = {
    args,
    env: { PATH: "/usr/bin" },
    lookup: () => {
      lookups.push(calls.length);
      return TOKEN;
    },
    gitCommonDir: () => join(root, ".git"),
    workTreeRoots: () => [root],
    isIgnored: (workTree, path) => path.startsWith(join(workTree, "inputs") + "/"),
    now: () => new Date(2026, 11, 2, 9, 30),
    packageDir,
    corpusDir,
    cwd: root,
    run: async (command, childArgs, env) => {
      calls.push({ command, args: childArgs, env });
      if (command.endsWith("playwright") && writeRuns !== undefined && env.ASSIST_E2E_LIVE_DIR !== undefined) writeRuns(env.ASSIST_E2E_LIVE_DIR);
      return command.endsWith("playwright") ? playwrightExit : 0;
    },
    log: (text) => logs.push(text),
    error: (text) => errors.push(text),
  };
  return { deps, calls, errors, logs, lookups, corpusDir, root };
}

describe("mainLive with --update-recordings", () => {
  it("with --from-runs, needs no token, starts no child, and copies the recordings of the first matching run", async () => {
    const runsDir = folder();
    writeRun(runsDir, 1, { complete: false });
    writeRun(runsDir, 2);
    const live = liveDeps(["presentation", "--update-recordings", "--from-runs", runsDir]);
    expect(await mainLive(live.deps)).toBe(0);
    expect(live.lookups).toEqual([]);
    expect(live.calls).toEqual([]);
    expect(recordingsOf(live.corpusDir).join("\n")).toContain("run 2 extract");
    expect(live.logs.join("\n")).toContain(join(runsDir, "run-2"));
  });

  it("reads a relative --from-runs folder from the folder of the shell", async () => {
    const live = liveDeps(["presentation", "--update-recordings", "--from-runs", "runs"]);
    writeRun(join(live.root, "runs"), 1);
    expect(await mainLive(live.deps)).toBe(0);
    expect(recordingsOf(live.corpusDir).join("\n")).toContain("run 1 extract");
  });

  it("with --from-runs and no matching run, exits 1, names the reasons, and changes no file", async () => {
    const runsDir = folder();
    writeRun(runsDir, 1, { signature: OTHER });
    const live = liveDeps(["presentation", "--update-recordings", "--from-runs", runsDir]);
    const before = snapshot(live.corpusDir);
    expect(await mainLive(live.deps)).toBe(1);
    expect(live.errors.join("\n")).toMatch(/No run matches the baseline.*run-1/s);
    expect(snapshot(live.corpusDir)).toEqual(before);
  });

  it("without --from-runs, runs the live tier first, then copies from the first matching run of this launch only", async () => {
    const live = liveDeps(["presentation", "--update-recordings"], (dir) => {
      writeRun(dir, 1, { signature: OTHER });
      writeRun(dir, 2);
      writeRun(dir, 3);
    });
    expect(await mainLive(live.deps)).toBe(0);
    expect(live.lookups).toEqual([0]);
    expect(live.calls.map((call) => call.args[0])).toEqual(["build", "test"]);
    expect(recordingsOf(live.corpusDir).join("\n")).toContain("run 2 extract");
  });

  it("without --from-runs, copies from a matching run when another run failed, but exits with the code of the live tier and says so (review O3)", async () => {
    const live = liveDeps(
      ["presentation", "--update-recordings"],
      (dir) => {
        writeRun(dir, 1, { signature: OTHER });
        writeRun(dir, 2);
        writeRun(dir, 3);
      },
      1,
    );
    expect(await mainLive(live.deps)).toBe(1);
    expect(recordingsOf(live.corpusDir).join("\n")).toContain("run 2 extract");
    expect(live.errors.join("\n")).toMatch(/live tier exited with 1.*copied the recordings of run-2/is);
  });

  it("without --from-runs, copies nothing from a run of an earlier launch", async () => {
    const live = liveDeps(["presentation", "--update-recordings", "--runs", "1"], (dir) => writeRun(dir, 2, { signature: OTHER }));
    const dir = join(live.root, "inputs", "e2e-runs", "2026-12-02", "presentation");
    writeRun(dir, 1);
    const before = snapshot(live.corpusDir);
    expect(await mainLive(live.deps)).toBe(1);
    expect(live.errors.join("\n")).toMatch(/No run matches the baseline.*run-2/s);
    expect(live.errors.join("\n")).not.toMatch(/run-1:/);
    expect(snapshot(live.corpusDir)).toEqual(before);
  });
});
