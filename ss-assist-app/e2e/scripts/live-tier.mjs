// The launchers of the live tier (slice 5 Task 29), without their side effects at import, so that
// e2e/scripts/live-tier.test.ts can run them with no keychain and no child process.
// - pnpm e2e:live <entry-id> [--runs <n>] (e2e/scripts/live.mjs): look up the keychain token first. With no token, stop
//   before the build and before a browser. Else build the UI and run live.spec.ts of the entry in record mode.
// - pnpm e2e:live <entry-id> --update-recordings [--runs <n>]: the live tier as above, then copy the recordings of the
//   first run of this launch whose signature matches the baseline into recordings/ of the entry (update-recordings.mjs,
//   slice 5 Task 30). The copy runs also when the live tier failed, because one matching run is enough. The exit code
//   is then still the code of the live tier, so that the drift of the other runs is not lost (review O3).
// - pnpm e2e:live <entry-id> --update-recordings --from-runs <folder>: no token, no build, no browser, and no model call.
//   Copy the recordings of the first matching run of the run folders in <folder>, such as
//   inputs/e2e-runs/<date>/<entry-id>. So a run that Nic already approved can give the recordings with no new live run.
// - pnpm e2e:baseline <entry-id> --from <run-folder> (e2e/scripts/baseline.mjs): write baseline.json of the entry from
//   the signature of a complete run. Nic approves each baseline. Nothing else writes it.
// - A real entry needs ASSIST_E2E_CORPUS=real (slice 5 Task 31, corpus-dirs.mjs). Each command then writes to the folder of
//   the entry in inputs/e2e-corpus/ of the primary checkout, and the run folders must also be in its inputs/.
// The token goes to Playwright in its env only, as ASSIST_E2E_LIVE_TOKEN. e2e/helpers/configParts.ts takes it out of the
// env and gives it to the wrangler child only. No function here prints, logs, or writes the token.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { SANDPIT_ACCOUNT_ID } from "../../scripts/dev-env.mjs";
import { ENTRY_ID, checkIgnoredDir, corpusDirOf, inputsDirOf, inside, realCorpusDirOf } from "./corpus-dirs.mjs";
import { updateRecordings } from "./update-recordings.mjs";

const LIVE_USAGE = "Usage: pnpm e2e:live <entry-id> [--runs <n>] [--update-recordings [--from-runs <folder>]]";
const BASELINE_USAGE = "Usage: pnpm e2e:baseline <entry-id> --from <run-folder>";
const DEFAULT_RUNS = 3;

export const NO_TOKEN_TEXT =
  "No Cloudflare token in the keychain (secret-tool lookup service cloudflare account schemeserve-sandpit). The live tier calls Workers AI and needs the token, as pnpm dev does. No browser started.";

function usage(text, reason) {
  return new Error(`${reason} ${text}`);
}

function wholeNumber(text) {
  return typeof text === "string" && /^\d+$/.test(text) && Number(text) >= 1 ? Number(text) : undefined;
}

// update is set only with --update-recordings. Its fromRuns is the folder of --from-runs, or undefined.
export function parseLiveArgs(args) {
  const [entryId, ...rest] = args;
  if (entryId === undefined || !ENTRY_ID.test(entryId)) throw usage(LIVE_USAGE, "Give the id of a corpus entry.");
  let runs;
  let updateRecordings = false;
  let fromRuns;
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    if (flag === "--update-recordings") {
      updateRecordings = true;
      continue;
    }
    if (flag === "--from-runs") {
      fromRuns = rest[index + 1];
      if (fromRuns === undefined || fromRuns === "" || fromRuns.startsWith("--")) throw usage(LIVE_USAGE, "--from-runs needs a folder.");
      index += 1;
      continue;
    }
    if (flag !== "--runs") throw usage(LIVE_USAGE, `Unknown argument ${JSON.stringify(flag)}.`);
    runs = wholeNumber(rest[index + 1]);
    if (runs === undefined) throw usage(LIVE_USAGE, "--runs needs a whole number from 1.");
    index += 1;
  }
  if (fromRuns !== undefined && !updateRecordings) throw usage(LIVE_USAGE, "--from-runs needs --update-recordings.");
  if (fromRuns !== undefined && runs !== undefined) throw usage(LIVE_USAGE, "--from-runs starts no live run, so it takes no --runs.");
  return { entryId, runs, ...(updateRecordings ? { update: { fromRuns } } : {}) };
}

// Copies the recordings of the first matching run, and gives the run folder, or null when no run matched. runs limits
// the search to those runs.
function copyRecordings({ entryId, corpusDir, runsDir, runs, log, error }) {
  try {
    const result = updateRecordings({ entryId, corpusDir, runsDir, runs });
    const skipped = result.rejected.map((item) => `\n- ${item.name}: ${item.reason}`).join("");
    log(`Copied ${result.files.length} recordings of ${result.from} to ${join(corpusDir, entryId, "recordings")}.${skipped === "" ? "" : ` Runs before it that did not match:${skipped}`}\nRun pnpm e2e, and review the diff before you commit it.`);
    return result.from;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return null;
  }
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
  return join(inputsDirOf(gitCommonDir), "e2e-runs");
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

// No run folder can be committed (review O9 of Task 29).
export function checkRunsDir({ dir, workTreeRoots, isIgnored }) {
  checkIgnoredDir({ dir, workTreeRoots, isIgnored, what: "ASSIST_E2E_RUNS_DIR or the default runs folder" });
}

// deps: { args, env, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, corpusDir, run, log, error }.
// corpusDir is the synthetic corpus. The folder of a real entry comes from gitCommonDir().
// workTreeRoots() gives the roots of the work trees that can hold the runs folder. isIgnored(root, path) asks git of
// that work tree whether it ignores path. run(command, args, env) runs
// a child to its end and gives its exit code. The result is the exit code of the launcher.
export async function mainLive(deps) {
  const { args, env, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, cwd, run, log, error } = deps;
  const locate = (entryId) => corpusDirOf({ entryId, env, syntheticDir: deps.corpusDir, realDir: () => realCorpusDirOf(gitCommonDir()) });
  // --update-recordings --from-runs makes no live run, so it needs no token.
  let parsed;
  try {
    parsed = parseLiveArgs(args);
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
  if (parsed.update?.fromRuns !== undefined) {
    const runsDir = resolve(cwd ?? process.cwd(), parsed.update.fromRuns);
    try {
      const { dir: corpusDir } = locate(parsed.entryId);
      return copyRecordings({ entryId: parsed.entryId, corpusDir, runsDir, log, error }) === null ? 1 : 0;
    } catch (failure) {
      error(failure instanceof Error ? failure.message : String(failure));
      return 1;
    }
  }
  // The token first: with no token, nothing else happens.
  const token = lookup();
  if (!token) {
    error(NO_TOKEN_TEXT);
    return 1;
  }
  let plan;
  try {
    const { entryId, runs } = parsed;
    const { corpus, dir: corpusDir } = locate(entryId);
    const entry = readEntry(corpusDir, entryId);
    const count = runs ?? wholeNumber(String(entry.liveRuns)) ?? DEFAULT_RUNS;
    const root = runsRootOf({ env, gitCommonDir: gitCommonDir() });
    checkRunsDir({ dir: root, workTreeRoots: workTreeRoots(), isIgnored });
    // A run folder of a real entry holds case data.
    if (corpus === "real" && !inside(inputsDirOf(gitCommonDir()), root)) throw new Error(`${entryId} is a real entry, so its run folders must stay in inputs/. Remove ASSIST_E2E_RUNS_DIR from the env.`);
    if (env.ASSIST_E2E_RUNS_DIR === undefined || env.ASSIST_E2E_RUNS_DIR === "") {
      const inputs = dirname(root);
      if (!existsSync(inputs)) throw new Error(`The primary checkout has no ${inputs}. Create it, or set ASSIST_E2E_RUNS_DIR.`);
    }
    const dir = join(root, localDate(now()), entryId);
    mkdirSync(dir, { recursive: true });
    const first = nextRunNumber(readdirSync(dir));
    plan = { entryId, corpusDir, count, dir, first };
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
  const tested = await run(bin("playwright"), ["test", "-c", "e2e", "live.spec", "--project", `chromium-${plan.entryId}`], {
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
  if (parsed.update === undefined) return tested;
  const launched = Array.from({ length: plan.count }, (_, index) => plan.first + index);
  const copied = copyRecordings({ entryId: plan.entryId, corpusDir: plan.corpusDir, runsDir: plan.dir, runs: launched, log, error });
  if (tested === 0) return copied === null ? 1 : 0;
  const what = copied === null ? "It copied no recording" : `It copied the recordings of ${basename(copied)}`;
  error(`The live tier exited with ${tested}: at least one run failed or differs from the baseline. The report names each one. ${what}, but the exit code stays ${tested}.`);
  return tested;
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

// deps: { args, corpusDir, env?, gitCommonDir?, cwd?, log, error }. A real entry needs env and gitCommonDir.
// A relative run folder is relative to cwd: pnpm gives the folder of the
// shell as INIT_CWD, because it runs the script in the package folder. The result is the exit code.
export function mainBaseline(deps) {
  const { args, env = {}, gitCommonDir, cwd, log, error } = deps;
  try {
    const parsed = parseBaselineArgs(args);
    const entryId = parsed.entryId;
    const from = cwd === undefined ? parsed.from : resolve(cwd, parsed.from);
    const { dir: corpusDir } = corpusDirOf({ entryId, env, syntheticDir: deps.corpusDir, realDir: () => realCorpusDirOf(gitCommonDir()) });
    const path = writeBaseline({ entryId, from, corpusDir });
    log(`Wrote ${path} from ${from}. Review the diff before you commit it.`);
    return 0;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
}
