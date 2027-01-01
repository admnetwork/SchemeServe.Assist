import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { limitMinutesOf } from "./spec-live-limit.mjs";
import { mainSpecLive, nextFolder, parseSpecArgs, type SpecLiveDeps } from "./spec-live-tier.mjs";

// The launcher of the start-to-end run. The keychain lookup and the child runner are fake, so no child starts.

const TOKEN = "fake-token-for-test-only";
const folders: string[] = [];
afterEach(() => {
  for (const one of folders.splice(0)) rmSync(one, { recursive: true, force: true });
});

type Call = { command: string; args: string[]; env: Record<string, string | undefined> };

function setup(overrides: Partial<SpecLiveDeps> = {}) {
  const root = mkdtempSync(join(tmpdir(), "assist-spec-live-"));
  folders.push(root);
  mkdirSync(join(root, "inputs"));
  writeFileSync(join(root, "inputs", "Property Owners Spec - fake.txt"), "1. Rules");
  writeFileSync(join(root, "other.md"), "# Rules");
  mkdirSync(join(root, "ss-assist-app", "eval", "e4", "second"), { recursive: true });
  writeFileSync(join(root, "ss-assist-app", "eval", "e4", "second", "specification.txt"), "Rules");
  const calls: Call[] = [];
  const said: string[] = [];
  const deps: SpecLiveDeps = {
    args: [],
    env: { PATH: "/usr/bin", CLOUDFLARE_API_TOKEN: "inherited", PW_TEST_REPORTER: "blob" },
    cwd: root,
    lookup: () => TOKEN,
    gitCommonDir: () => join(root, ".git"),
    workTreeRoots: () => [root],
    isIgnored: (workTree, path) => path.startsWith(`${join(workTree, "inputs")}/`),
    now: () => new Date(2026, 11, 31, 9, 30),
    packageDir: join(root, "ss-assist-app"),
    run: async (command, args, env) => {
      calls.push({ command, args, env });
      return 0;
    },
    log: (text) => said.push(text),
    error: (text) => said.push(text),
    ...overrides,
  };
  return { root, calls, said, deps };
}

describe("mainSpecLive", () => {
  it("builds the page one time, then runs the config in watch mode for each default file, each with a new folder", async () => {
    const { root, calls, said, deps } = setup();
    expect(await mainSpecLive(deps)).toBe(0);
    expect(calls.map(({ command }) => command.split("/").at(-1))).toEqual(["vite", "playwright", "playwright"]);
    const [first, second] = [calls[1]!, calls[2]!];
    expect(first.args).toEqual(["test", "-c", "e2e/spec-live.config.ts"]);
    expect(first.env).toMatchObject({ ASSIST_E2E_AI_MODE: "watch", ASSIST_E2E_SPEC_FILE: join(root, "inputs", "Property Owners Spec - fake.txt"), ASSIST_E2E_SPEC_DIR: join(root, "inputs", "eval-runs", "spec-live-2026-12-31-1"), ASSIST_E2E_SPEC_RATINGS: "1", ASSIST_E2E_SPEC_POLICY: "careful", ASSIST_E2E_LIVE_TOKEN: TOKEN });
    expect(second.env.ASSIST_E2E_SPEC_FILE).toBe(join(root, "ss-assist-app", "eval", "e4", "second", "specification.txt"));
    expect(second.env.ASSIST_E2E_SPEC_DIR).toMatch(/-2$/);
    expect(existsSync(String(second.env.ASSIST_E2E_SPEC_DIR))).toBe(true);
    // The token goes to Playwright only, and in no text.
    expect(first.env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
    expect(first.env).not.toHaveProperty("PW_TEST_REPORTER");
    expect(JSON.stringify([calls[0], calls.map(({ args }) => args), said])).not.toContain(TOKEN);
  });

  it("takes the files from the folder of the shell, and goes on after a run that fails", async () => {
    const { root, calls, said, deps } = setup({ args: ["--", "other.md", "inputs/Property Owners Spec - fake.txt", "--no-ratings", "--first-answers"] });
    const run: SpecLiveDeps["run"] = async (...args) => (await deps.run(...args), args[2].ASSIST_E2E_SPEC_FILE === join(root, "other.md") ? 1 : 0);
    expect(await mainSpecLive({ ...deps, run })).toBe(1);
    expect(calls.slice(1).map(({ env }) => env.ASSIST_E2E_SPEC_FILE)).toEqual([join(root, "other.md"), join(root, "inputs", "Property Owners Spec - fake.txt")]);
    expect(calls[1]!.env).toMatchObject({ ASSIST_E2E_SPEC_RATINGS: "0", ASSIST_E2E_SPEC_POLICY: "first" });
    expect(said.at(-1)).toMatch(/^FAILED +other\.md: .+-1\/overview\.txt\ncomplete +Property Owners .+-2\/overview\.txt$/);
  });

  it("takes a place in the queue for the build only, when the run asks for it", async () => {
    const { calls, deps } = setup({ args: ["--queue-build-only"] });
    expect(await mainSpecLive(deps)).toBe(0);
    expect(calls.map(({ command }) => command.split("/").at(-1))).toEqual(["run-heavy.sh", "playwright", "playwright"]);
    expect(calls[0]!.args.map((one) => one.split("/").at(-1))).toEqual(["--", "vite", "build", "--outDir", ".dist", "--emptyOutDir"]);
    // The build did not start, because the queue had no place.
    const full = setup({ args: ["--queue-build-only"] });
    expect(await mainSpecLive({ ...full.deps, run: async (...args) => (await full.deps.run(...args), 75) })).toBe(75);
    expect(full.calls).toHaveLength(1);
  });

  it("starts no child with no token, no file, a wrong argument, or a folder that git does not ignore", async () => {
    for (const overrides of [{ lookup: () => null }, { args: ["missing.md"] }, { args: ["--fast"] }, { args: ["other.md", "missing.md"] }, { isIgnored: () => false }]) {
      const { calls, said, deps } = setup(overrides);
      expect(await mainSpecLive(deps)).toBe(1);
      expect(calls).toEqual([]);
      expect(said).toHaveLength(1);
    }
  });

  it("gives the run the folder with the replies of an earlier run, and starts no child with a folder that has none", async () => {
    const { root, calls, said, deps } = setup({ args: ["other.md", "--replies", "earlier"] });
    mkdirSync(join(root, "earlier", "replies"), { recursive: true });
    expect(await mainSpecLive(deps)).toBe(1);
    expect(said).toEqual([expect.stringContaining(`No saved replies in ${join(root, "earlier")}`)]);
    writeFileSync(join(root, "earlier", "replies", "001-build_plan-0-1.json"), "{}");
    expect(await mainSpecLive(deps)).toBe(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.env).toMatchObject({ ASSIST_E2E_SPEC_FILE: join(root, "other.md"), ASSIST_E2E_SPEC_REPLIES: join(root, "earlier", "replies") });
    // An old value of the shell gives no replies.
    const plain = setup({ args: ["other.md"], env: { ASSIST_E2E_SPEC_REPLIES: "/old" } });
    expect(await mainSpecLive(plain.deps)).toBe(0);
    expect(plain.calls[1]!.env.ASSIST_E2E_SPEC_REPLIES).toBe("");
    for (const args of [["--replies"], ["--replies", "--no-ratings"], ["--replies", "a", "--replies", "b"]]) expect(() => parseSpecArgs(args)).toThrow(/--replies/);
  });

  it("stops after a failed build of the page", async () => {
    const { calls, deps } = setup();
    expect(await mainSpecLive({ ...deps, run: async (...args) => (await deps.run(...args), 2) })).toBe(2);
    expect(calls).toHaveLength(1);
  });
});

it("takes the limit of a run from the env, and starts no child with a bad one", async () => {
  expect([{}, { ASSIST_E2E_SPEC_LIMIT_MINUTES: "" }, { ASSIST_E2E_SPEC_LIMIT_MINUTES: "90" }].map(limitMinutesOf)).toEqual([60, 60, 90]);
  for (const bad of ["0", "-5", "1.5", "an hour", "100000"]) expect(() => limitMinutesOf({ ASSIST_E2E_SPEC_LIMIT_MINUTES: bad })).toThrow(/whole number of minutes from 1 to 1440/);
  const good = setup({ env: { ASSIST_E2E_SPEC_LIMIT_MINUTES: "90" } });
  expect(await mainSpecLive(good.deps)).toBe(0);
  expect(good.calls[1]!.env.ASSIST_E2E_SPEC_LIMIT_MINUTES).toBe("90");
  const bad = setup({ env: { ASSIST_E2E_SPEC_LIMIT_MINUTES: "soon" } });
  expect(await mainSpecLive(bad.deps)).toBe(1);
  expect(bad.calls).toEqual([]);
});

it("counts the folders of one day", () => {
  expect(nextFolder(["spec-live-2026-12-31-9", "spec-live-2026-12-31-10", "spec-live-2026-12-30-40", "e4"], "2026-12-31")).toBe("spec-live-2026-12-31-11");
  expect(parseSpecArgs([])).toEqual({ files: [], hasRatings: true, policy: "careful", isQueued: false });
});
