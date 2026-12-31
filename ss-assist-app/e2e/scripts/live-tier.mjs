// The launchers of the live tier (slice 5 Task 29), without their side effects at import, so that
// e2e/scripts/live-tier.test.ts can run them with no keychain and no child process.
// - pnpm e2e:live <entry-id> [--runs <n>] (e2e/scripts/live.mjs): look up the keychain token first. With no token, stop
//   before the build and before a browser. Else build the UI and run live.spec.ts of the entry in record mode.
// - pnpm e2e:baseline <entry-id> --from <run-folder> (e2e/scripts/baseline.mjs): write baseline.json of the entry from
//   the signature of a complete run. Nic approves each baseline. Nothing else writes it.
// The token goes to Playwright in its env only, as ASSIST_E2E_LIVE_TOKEN. e2e/helpers/configParts.ts takes it out of the
// env and gives it to the wrangler child only. No function here prints, logs, or writes the token.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { SANDPIT_ACCOUNT_ID } from "../../scripts/dev-env.mjs";

const LIVE_USAGE = "Usage: pnpm e2e:live <entry-id> [--runs <n>]";
const BASELINE_USAGE = "Usage: pnpm e2e:baseline <entry-id> --from <run-folder>";
const ENTRY_ID = /^[a-z0-9][a-z0-9-]*$/;
const DEFAULT_RUNS = 3;

export const NO_TOKEN_TEXT =
  "No Cloudflare token in the keychain (secret-tool lookup service cloudflare account schemeserve-sandpit). The live tier calls Workers AI and needs the token, as pnpm dev does. No browser started.";

function usage(text, reason) {
  return new Error(`${reason} ${text}`);
}

function wholeNumber(text) {
  return typeof text === "string" && /^\d+$/.test(text) && Number(text) >= 1 ? Number(text) : undefined;
}

export function parseLiveArgs(args) {
  const [entryId, ...rest] = args;
  if (entryId === undefined || !ENTRY_ID.test(entryId)) throw usage(LIVE_USAGE, "Give the id of a corpus entry.");
  let runs;
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] !== "--runs") throw usage(LIVE_USAGE, `Unknown argument ${JSON.stringify(rest[index])}.`);
    runs = wholeNumber(rest[index + 1]);
    if (runs === undefined) throw usage(LIVE_USAGE, "--runs needs a whole number from 1.");
    index += 1;
  }
  return { entryId, runs };
}

export function parseBaselineArgs(args) {
  const [entryId, flag, from, ...rest] = args;
  if (entryId === undefined || !ENTRY_ID.test(entryId) || flag !== "--from" || from === undefined || from === "" || rest.length > 0) {
    throw usage(BASELINE_USAGE, "Give the id of a corpus entry and a run folder.");
  }
  return { entryId, from };
}

// The root of the run folders: ASSIST_E2E_RUNS_DIR, else inputs/e2e-runs of the primary checkout. Git ignores inputs/.
// A worktree has no inputs/, so the root comes from the common git folder of the checkout, not from the worktree.
export function runsRootOf({ env, gitCommonDir }) {
  const override = env.ASSIST_E2E_RUNS_DIR;
  if (override !== undefined && override !== "") {
    if (!isAbsolute(override)) throw new Error("ASSIST_E2E_RUNS_DIR must be an absolute path.");
    return override;
  }
  if (!isAbsolute(gitCommonDir)) throw new Error("The common git folder must be an absolute path.");
  return join(dirname(gitCommonDir), "inputs", "e2e-runs");
}

export function localDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function nextRunNumber(names) {
  const numbers = names.map((name) => /^run-(\d+)$/.exec(name)).filter((match) => match !== null).map((match) => Number(match[1]));
  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
}

function readEntry(corpusDir, entryId) {
  const path = join(corpusDir, entryId, "entry.json");
  if (!existsSync(path)) throw new Error(`No corpus entry ${entryId} in ${corpusDir}.`);
  return JSON.parse(readFileSync(path, "utf8"));
}

// The env of a child: no Cloudflare value and no token of the live tier. Also no reporter and no test setting of
// Playwright from the parent env, such as PW_TEST_REPORTER=blob: a blob report or UI mode can write webServer.env, and
// so the token, to a file (review O2 of Task 29). The reporters of the config apply.
export function childEnv(env) {
  const dropped = (name) => name.startsWith("CLOUDFLARE_") || name === "ASSIST_E2E_LIVE_TOKEN" || name === "PW_TEST_REPORTER" || name.startsWith("PWTEST_");
  return Object.fromEntries(Object.entries(env).filter(([name, value]) => value !== undefined && !dropped(name)));
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

// A runs folder inside a work tree must be one that git ignores, so that no run folder can be committed (review O9 of
// Task 29). The work tree that holds the path most closely checks it: a worktree can sit inside the primary checkout.
export function checkRunsDir({ dir, workTreeRoots, isIgnored }) {
  const holders = workTreeRoots.filter((root) => inside(root, dir)).sort((a, b) => b.length - a.length);
  if (holders.length === 0) return;
  if (!isIgnored(holders[0], dir)) throw new Error(`ASSIST_E2E_RUNS_DIR or the default runs folder ${dir} is inside the work tree ${holders[0]}, and git does not ignore it. Choose an ignored folder, such as inputs/.`);
}

// deps: { args, env, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, corpusDir, run, log, error }.
// workTreeRoots() gives the roots of the work trees that can hold the runs folder. isIgnored(root, path) asks git of
// that work tree whether it ignores path. run(command, args, env) runs
// a child to its end and gives its exit code. The result is the exit code of the launcher.
export async function mainLive(deps) {
  const { args, env, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, corpusDir, run, log, error } = deps;
  // The token first: with no token, nothing else happens.
  const token = lookup();
  if (!token) {
    error(NO_TOKEN_TEXT);
    return 1;
  }
  let plan;
  try {
    const { entryId, runs } = parseLiveArgs(args);
    const entry = readEntry(corpusDir, entryId);
    const count = runs ?? wholeNumber(String(entry.liveRuns)) ?? DEFAULT_RUNS;
    const root = runsRootOf({ env, gitCommonDir: gitCommonDir() });
    checkRunsDir({ dir: root, workTreeRoots: workTreeRoots(), isIgnored });
    if (env.ASSIST_E2E_RUNS_DIR === undefined || env.ASSIST_E2E_RUNS_DIR === "") {
      const inputs = dirname(root);
      if (!existsSync(inputs)) throw new Error(`The primary checkout has no ${inputs}. Create it, or set ASSIST_E2E_RUNS_DIR.`);
    }
    const dir = join(root, localDate(now()), entryId);
    mkdirSync(dir, { recursive: true });
    const first = nextRunNumber(readdirSync(dir));
    plan = { entryId, count, dir, first };
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
  const bin = (name) => join(packageDir, "node_modules", ".bin", name);
  const plain = childEnv(env);
  const runs = plan.count === 1 ? "1 run" : `${plan.count} runs`;
  log(`Live tier on ${plan.entryId}: ${runs}, one at a time, from run-${plan.first} in ${plan.dir}.`);
  const built = await run(bin("vite"), ["build", "--outDir", "e2e/.dist", "--emptyOutDir"], plain);
  if (built !== 0) return built;
  const xdg = join(packageDir, ".wrangler", "xdg");
  mkdirSync(xdg, { recursive: true });
  return run(bin("playwright"), ["test", "-c", "e2e", "live.spec", "--project", `chromium-${plan.entryId}`], {
    ...plain,
    ASSIST_E2E_AI_MODE: "record",
    ASSIST_E2E_RECORD_DIR: plan.dir,
    ASSIST_E2E_LIVE_DIR: plan.dir,
    ASSIST_E2E_LIVE_FIRST: String(plan.first),
    ASSIST_E2E_LIVE_RUNS: String(plan.count),
    ASSIST_E2E_LIVE_TOKEN: token,
    ASSIST_E2E_LIVE_ACCOUNT: SANDPIT_ACCOUNT_ID,
    ASSIST_E2E_LIVE_XDG: xdg,
  });
}

function readJsonFile(path, what) {
  if (!existsSync(path)) throw new Error(`The run folder has no ${what}.`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`The ${what} of the run folder is not valid JSON.`);
  }
}

// Writes <corpusDir>/<entryId>/baseline.json from the signature of a complete run, and gives its path.
export function writeBaseline({ entryId, from, corpusDir }) {
  readEntry(corpusDir, entryId);
  const run = readJsonFile(join(from, "run.json"), "run.json");
  if (typeof run !== "object" || run === null || run.version !== 1) throw new Error("The run.json of the run folder has an unknown version.");
  if (run.entry !== entryId) throw new Error(`The run folder holds a run of ${run.entry}, not of ${entryId}.`);
  if (run.complete !== true) throw new Error(`The run is incomplete: ${run.reason ?? "no reason"}. An incomplete run cannot be a baseline.`);
  const signature = readJsonFile(join(from, "signature.json"), "signature.json");
  if (typeof signature !== "object" || signature === null || Array.isArray(signature) || !Array.isArray(signature.done) || !Array.isArray(signature.body)) {
    throw new Error("The signature.json of the run folder is not a signature.");
  }
  const path = join(corpusDir, entryId, "baseline.json");
  writeFileSync(path, `${JSON.stringify(signature, null, 2)}\n`);
  return path;
}

// deps: { args, corpusDir, cwd?, log, error }. A relative run folder is relative to cwd: pnpm gives the folder of the
// shell as INIT_CWD, because it runs the script in the package folder. The result is the exit code.
export function mainBaseline(deps) {
  const { args, corpusDir, cwd, log, error } = deps;
  try {
    const parsed = parseBaselineArgs(args);
    const entryId = parsed.entryId;
    const from = cwd === undefined ? parsed.from : resolve(cwd, parsed.from);
    const path = writeBaseline({ entryId, from, corpusDir });
    log(`Wrote ${path} from ${from}. Review the diff before you commit it.`);
    return 0;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
}
