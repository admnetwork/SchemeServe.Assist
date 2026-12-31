import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localDate, mainBaseline, mainLive, nextRunNumber, parseBaselineArgs, parseLiveArgs, runsRootOf, writeBaseline, type LiveDeps } from "./live-tier.mjs";

// The launchers of the live tier (slice 5 Task 29): pnpm e2e:live <entry-id> and pnpm e2e:baseline <entry-id> --from
// <run-folder>. The launcher looks up the keychain token before anything else. With no token it stops before a build and
// before a browser. The token goes to Playwright in the env only, never on a command line. The tests inject the keychain
// lookup and the child runner, so they need no keychain and start no child.

const TOKEN = "fake-token-for-test-only";
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-live-tier-"));
  folders.push(path);
  return path;
}

const SIGNATURE = { decisions: [], done: [{ kind: "misfit", name: "ERN_Exempt", value: "Yes", source: "clef", answers: [] }], decided: [], body: [], mapped: [], issues: [], unused: [], notRead: [], visionPages: [], drops: [], merged: 0, failedUnits: [], info: { repairedTexts: 0 } };

// A package folder with a corpus entry, and a primary checkout with inputs/.
function layout(): { packageDir: string; corpusDir: string; gitCommonDir: string; root: string } {
  const root = folder();
  mkdirSync(join(root, ".git"));
  mkdirSync(join(root, "inputs"));
  const packageDir = join(root, "ss-assist-app");
  const corpusDir = join(packageDir, "e2e", "corpus");
  mkdirSync(join(corpusDir, "presentation"), { recursive: true });
  writeFileSync(join(corpusDir, "presentation", "entry.json"), JSON.stringify({ id: "presentation", liveRuns: 3 }));
  return { packageDir, corpusDir, gitCommonDir: join(root, ".git"), root };
}

type Call = { command: string; args: string[]; env: Record<string, string | undefined> };

function deps(overrides: Partial<LiveDeps> & { token?: string | null } = {}): { deps: LiveDeps; calls: Call[]; errors: string[]; logs: string[]; lookups: number[] } {
  const { packageDir, corpusDir, gitCommonDir, root } = layout();
  const calls: Call[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  const lookups: number[] = [];
  const { token: given, ...rest } = overrides;
  const token = given === undefined ? TOKEN : given;
  const base: LiveDeps = {
    args: ["presentation"],
    env: { PATH: "/usr/bin", CLOUDFLARE_API_TOKEN: "inherited", CLOUDFLARE_ACCOUNT_ID: "inherited" },
    lookup: () => {
      lookups.push(calls.length);
      return token;
    },
    gitCommonDir: () => gitCommonDir,
    // The fake checkout ignores inputs/ only, as the .gitignore of the repo does.
    workTreeRoots: () => [root],
    isIgnored: (workTree, path) => path.startsWith(join(workTree, "inputs") + "/"),
    now: () => new Date(2026, 11, 2, 9, 30),
    packageDir,
    corpusDir,
    run: async (command, args, env) => {
      calls.push({ command, args, env });
      return 0;
    },
    log: (text) => logs.push(text),
    error: (text) => errors.push(text),
  };
  return { deps: { ...base, ...rest }, calls, errors, logs, lookups };
}

describe("parseLiveArgs", () => {
  it("reads the entry id and an optional count of runs", () => {
    expect(parseLiveArgs(["presentation"])).toEqual({ entryId: "presentation", runs: undefined });
    expect(parseLiveArgs(["presentation", "--runs", "5"])).toEqual({ entryId: "presentation", runs: 5 });
  });

  it("refuses no entry, a bad entry id, a bad count, and an unknown flag, with the usage", () => {
    for (const args of [[], ["../x"], ["presentation", "--runs", "0"], ["presentation", "--runs"], ["presentation", "--fast"]]) {
      expect(() => parseLiveArgs(args), args.join(" ")).toThrow(/Usage: pnpm e2e:live <entry-id>/);
    }
  });
});

describe("runsRootOf", () => {
  it("gives inputs/e2e-runs of the primary checkout, also from a worktree", () => {
    expect(runsRootOf({ env: {}, gitCommonDir: "/repo/.git" })).toBe("/repo/inputs/e2e-runs");
  });

  it("takes ASSIST_E2E_RUNS_DIR when it is set, and refuses a relative path", () => {
    expect(runsRootOf({ env: { ASSIST_E2E_RUNS_DIR: "/elsewhere/runs" }, gitCommonDir: "/repo/.git" })).toBe("/elsewhere/runs");
    expect(() => runsRootOf({ env: { ASSIST_E2E_RUNS_DIR: "runs" }, gitCommonDir: "/repo/.git" })).toThrow(/ASSIST_E2E_RUNS_DIR/);
  });
});

describe("the run numbers and the date", () => {
  it("gives the local date as YYYY-MM-DD", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("gives the next free run number", () => {
    expect(nextRunNumber([])).toBe(1);
    expect(nextRunNumber(["run-1", "run-2", "notes.txt", "run-x"])).toBe(3);
    expect(nextRunNumber(["run-7", "run-2"])).toBe(8);
  });
});

describe("mainLive", () => {
  it("with no keychain token, stops before the build and before a browser, and says why", async () => {
    const { deps: live, calls, errors } = deps({ token: null });
    expect(await mainLive(live)).toBe(1);
    expect(calls).toEqual([]);
    expect(errors.join("\n")).toMatch(/No Cloudflare token in the keychain/);
    expect(errors.join("\n")).toMatch(/No browser started/);
    expect(existsSync(join(live.gitCommonDir(), "..", "inputs", "e2e-runs"))).toBe(false);
  });

  it("looks up the token first, builds the UI, then runs the live spec of the entry with the plan in the env", async () => {
    const { deps: live, calls, lookups } = deps();
    expect(await mainLive(live)).toBe(0);
    expect(lookups).toEqual([0]);
    expect(calls).toHaveLength(2);
    const [build, playwright] = calls as [Call, Call];
    expect(build.command).toBe(join(live.packageDir, "node_modules", ".bin", "vite"));
    expect(build.args).toEqual(["build", "--outDir", "e2e/.dist", "--emptyOutDir"]);
    expect(JSON.stringify(build)).not.toContain(TOKEN);
    expect(playwright.command).toBe(join(live.packageDir, "node_modules", ".bin", "playwright"));
    expect(playwright.args).toEqual(["test", "-c", "e2e", "live.spec", "--project", "chromium-presentation"]);
    expect(JSON.stringify(playwright.args)).not.toContain(TOKEN);
    const dir = join(live.gitCommonDir(), "..", "inputs", "e2e-runs", "2026-12-02", "presentation");
    expect(playwright.env).toMatchObject({
      ASSIST_E2E_AI_MODE: "record",
      ASSIST_E2E_RECORD_DIR: join(dir),
      ASSIST_E2E_LIVE_DIR: join(dir),
      ASSIST_E2E_LIVE_FIRST: "1",
      ASSIST_E2E_LIVE_RUNS: "3",
      ASSIST_E2E_LIVE_TOKEN: TOKEN,
      ASSIST_E2E_LIVE_ACCOUNT: "ef056ebef7193953b503867b84027896",
      ASSIST_E2E_LIVE_XDG: join(live.packageDir, ".wrangler", "xdg"),
    });
    for (const call of calls) expect(Object.keys(call.env).filter((name) => name.startsWith("CLOUDFLARE_"))).toEqual([]);
    expect(existsSync(dir)).toBe(true);
  });

  it("starts after the last run of the day, and takes --runs over the count of the entry", async () => {
    const { deps: live, calls } = deps({ args: ["presentation", "--runs", "2"] });
    const dir = join(live.gitCommonDir(), "..", "inputs", "e2e-runs", "2026-12-02", "presentation");
    mkdirSync(join(dir, "run-1"), { recursive: true });
    mkdirSync(join(dir, "run-2"));
    expect(await mainLive(live)).toBe(0);
    expect(calls[1]?.env).toMatchObject({ ASSIST_E2E_LIVE_FIRST: "3", ASSIST_E2E_LIVE_RUNS: "2" });
  });

  it("stops with a reason for an unknown entry, and for a primary checkout with no inputs/", async () => {
    const unknown = deps({ args: ["missing"] });
    expect(await mainLive(unknown.deps)).toBe(1);
    expect(unknown.errors.join("\n")).toMatch(/No corpus entry missing/);
    expect(unknown.calls).toEqual([]);

    const noInputs = deps();
    rmSync(join(noInputs.deps.gitCommonDir(), "..", "inputs"), { recursive: true });
    expect(await mainLive(noInputs.deps)).toBe(1);
    expect(noInputs.errors.join("\n")).toMatch(/inputs/);
    expect(noInputs.calls).toEqual([]);
  });

  it("leaves the reporter and the test settings of the parent env out of the env of Playwright (review O2)", async () => {
    const { deps: live, calls } = deps({ env: { PATH: "/usr/bin", PW_TEST_REPORTER: "blob", PWTEST_BLOB_DO_NOT_REMOVE: "1", PLAYWRIGHT_HTML_OPEN: "never" } });
    expect(await mainLive(live)).toBe(0);
    const env = calls[1]?.env ?? {};
    expect(Object.keys(env).filter((name) => name === "PW_TEST_REPORTER" || name.startsWith("PWTEST_"))).toEqual([]);
    expect(env.PLAYWRIGHT_HTML_OPEN).toBe("never");
    expect(calls[1]?.args.some((arg) => arg.startsWith("--reporter") || arg === "--ui")).toBe(false);
  });

  it("refuses ASSIST_E2E_RUNS_DIR inside a work tree unless git ignores it (review O9)", async () => {
    const inside = deps();
    const root = join(inside.deps.gitCommonDir(), "..");
    const tracked = { ...inside.deps, env: { ...inside.deps.env, ASSIST_E2E_RUNS_DIR: join(root, "docs", "runs") } };
    expect(await mainLive(tracked)).toBe(1);
    expect(inside.errors.join("\n")).toMatch(/ASSIST_E2E_RUNS_DIR.*git does not ignore/);
    expect(inside.calls).toEqual([]);
    expect(existsSync(join(root, "docs"))).toBe(false);

    const ignored = deps();
    const ignoredRoot = join(ignored.deps.gitCommonDir(), "..");
    expect(await mainLive({ ...ignored.deps, env: { ...ignored.deps.env, ASSIST_E2E_RUNS_DIR: join(ignoredRoot, "inputs", "other-runs") } })).toBe(0);

    const outside = deps();
    expect(await mainLive({ ...outside.deps, env: { ...outside.deps.env, ASSIST_E2E_RUNS_DIR: join(folder(), "runs") } })).toBe(0);
  });

  it("checks a path with the work tree that holds it most closely, such as a worktree inside the primary checkout", async () => {
    const nested = deps();
    const root = join(nested.deps.gitCommonDir(), "..");
    const worktree = join(root, ".claude", "worktrees", "w1");
    const asked: string[] = [];
    const live: LiveDeps = {
      ...nested.deps,
      env: { ...nested.deps.env, ASSIST_E2E_RUNS_DIR: join(worktree, "inputs", "runs") },
      workTreeRoots: () => [root, worktree],
      isIgnored: (workTree, path) => {
        asked.push(workTree);
        return path.startsWith(join(workTree, "inputs") + "/");
      },
    };
    expect(await mainLive(live)).toBe(0);
    expect(asked).toEqual([worktree]);
  });

  it("does not run Playwright when the build fails, and gives its exit code", async () => {
    const calls: string[] = [];
    const { deps: live } = deps({
      run: async (command) => {
        calls.push(command);
        return 2;
      },
    });
    expect(await mainLive(live)).toBe(2);
    expect(calls).toHaveLength(1);
  });
});

describe("writeBaseline and mainBaseline", () => {
  function runFolder(complete: boolean, entry = "presentation"): string {
    const dir = join(folder(), "run-1");
    mkdirSync(dir);
    writeFileSync(join(dir, "run.json"), JSON.stringify({ version: 1, entry, run: 1, complete, reason: complete ? null : "1 model call failed and recorded nothing", calls: null }));
    writeFileSync(join(dir, "signature.json"), JSON.stringify(SIGNATURE));
    return dir;
  }

  it("writes baseline.json of the entry from the signature of a complete run", () => {
    const { corpusDir } = layout();
    const path = writeBaseline({ entryId: "presentation", from: runFolder(true), corpusDir });
    expect(path).toBe(join(corpusDir, "presentation", "baseline.json"));
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(SIGNATURE);
  });

  it("refuses an incomplete run, a run of another entry, a folder with no run.json, and an unknown entry, and writes nothing", () => {
    const { corpusDir } = layout();
    expect(() => writeBaseline({ entryId: "presentation", from: runFolder(false), corpusDir })).toThrow(/incomplete.*1 model call failed/);
    expect(() => writeBaseline({ entryId: "presentation", from: runFolder(true, "other"), corpusDir })).toThrow(/run of other/);
    expect(() => writeBaseline({ entryId: "presentation", from: folder(), corpusDir })).toThrow(/run\.json/);
    expect(() => writeBaseline({ entryId: "missing", from: runFolder(true), corpusDir })).toThrow(/No corpus entry missing/);
    expect(readdirSync(join(corpusDir, "presentation"))).toEqual(["entry.json"]);
  });

  it("reads <entry-id> --from <run-folder>, and gives the usage otherwise", () => {
    expect(parseBaselineArgs(["presentation", "--from", "/runs/run-1"])).toEqual({ entryId: "presentation", from: "/runs/run-1" });
    for (const args of [[], ["presentation"], ["presentation", "--from"], ["--from", "/runs/run-1"]]) {
      expect(() => parseBaselineArgs(args), args.join(" ")).toThrow(/Usage: pnpm e2e:baseline <entry-id> --from <run-folder>/);
    }
  });

  it("exits 1 with the reason, or 0 with the path of the baseline", () => {
    const { corpusDir } = layout();
    const errors: string[] = [];
    const logs: string[] = [];
    const io = { corpusDir, log: (text: string) => logs.push(text), error: (text: string) => errors.push(text) };
    expect(mainBaseline({ ...io, args: ["presentation", "--from", runFolder(false)] })).toBe(1);
    expect(errors.join("\n")).toMatch(/cannot be a baseline/);
    expect(mainBaseline({ ...io, args: ["presentation", "--from", runFolder(true)] })).toBe(0);
    expect(logs.join("\n")).toContain(join(corpusDir, "presentation", "baseline.json"));
  });
});

// A real entry (slice 5 Task 31). ASSIST_E2E_CORPUS=real turns the real corpus on. All output stays in inputs/.
describe("a real entry", () => {
  function withReal(overrides: Partial<LiveDeps> = {}) {
    const given = deps(overrides);
    const inputs = join(given.deps.gitCommonDir(), "..", "inputs");
    const realDir = join(inputs, "e2e-corpus");
    mkdirSync(join(realDir, "case-1"), { recursive: true });
    writeFileSync(join(realDir, "case-1", "entry.json"), JSON.stringify({ id: "case-1", liveRuns: 1 }));
    return { ...given, inputs, realDir, live: { ...given.deps, args: ["case-1"], env: { ...given.deps.env, ASSIST_E2E_CORPUS: "real", ...overrides.env } } };
  }

  it("runs the live tier of the entry, and keeps ASSIST_E2E_CORPUS in the env of Playwright", async () => {
    const { live, calls } = withReal();
    expect(await mainLive(live)).toBe(0);
    expect(calls[1]?.args).toContain("chromium-case-1");
    expect(calls[1]?.env).toMatchObject({ ASSIST_E2E_CORPUS: "real", ASSIST_E2E_LIVE_RUNS: "1" });
  });

  it("does not find the entry with no ASSIST_E2E_CORPUS, and names the setting", async () => {
    const { live, calls, errors } = withReal();
    expect(await mainLive({ ...live, env: {} })).toBe(1);
    expect(errors.join("\n")).toMatch(/No corpus entry case-1.*ASSIST_E2E_CORPUS=real/s);
    expect(calls).toEqual([]);
  });

  it("refuses a runs folder outside inputs/", async () => {
    const { live, calls, errors } = withReal({ env: { ASSIST_E2E_RUNS_DIR: join(folder(), "runs") } });
    expect(await mainLive(live)).toBe(1);
    expect(errors.join("\n")).toMatch(/case-1 is a real entry.*inputs\/.*ASSIST_E2E_RUNS_DIR/);
    expect(calls).toEqual([]);
  });

  it("writes the baseline and the recordings to the folder of the entry in inputs/", async () => {
    const { live, inputs, realDir, logs } = withReal();
    const runDir = join(inputs, "e2e-runs", "2026-12-02", "case-1", "run-1");
    mkdirSync(join(runDir, "recordings"), { recursive: true });
    writeFileSync(join(runDir, "run.json"), JSON.stringify({ version: 1, entry: "case-1", run: 1, complete: true, reason: null, calls: { attempts: 1, recorded: 1, failed: 0, stray: 0 } }));
    writeFileSync(join(runDir, "signature.json"), JSON.stringify(SIGNATURE));
    writeFileSync(join(runDir, "recordings", "a-1.json"), JSON.stringify({ version: 1, key: { hash: "1" }, reply: "r" }));
    const errors: string[] = [];
    const io = { corpusDir: live.corpusDir, gitCommonDir: live.gitCommonDir, log: (text: string) => logs.push(text), error: (text: string) => errors.push(text) };
    expect(mainBaseline({ ...io, env: { ASSIST_E2E_CORPUS: "real" }, args: ["case-1", "--from", runDir] })).toBe(0);
    expect(existsSync(join(realDir, "case-1", "baseline.json"))).toBe(true);
    expect(mainBaseline({ ...io, env: {}, args: ["case-1", "--from", runDir] })).toBe(1);
    expect(errors.join("\n")).toMatch(/ASSIST_E2E_CORPUS=real/);
    expect(await mainLive({ ...live, args: ["case-1", "--update-recordings", "--from-runs", join(runDir, "..")] })).toBe(0);
    expect(readdirSync(join(realDir, "case-1", "recordings"))).toEqual(["a-1.json"]);
    expect(readdirSync(live.corpusDir)).toEqual(["presentation"]);
  });
});
