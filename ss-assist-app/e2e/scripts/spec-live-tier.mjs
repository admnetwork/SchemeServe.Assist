// The launcher of the start-to-end run of "Build from a specification", without its side effects at import, so that
// e2e/scripts/spec-live-tier.test.ts can run it with no keychain and no child process. See spec-live.mjs.
// The token goes to Playwright in its env only, as in live-tier.mjs. No function here prints or writes it.

import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { SANDPIT_ACCOUNT_ID } from "../../scripts/dev-env.mjs";
import { checkRunsDir, childEnv, localDate, NO_TOKEN_TEXT } from "./live-tier.mjs";

export const SPEC_LIVE_USAGE = "Usage: pnpm e2e:spec-live [<file>] [--ratings] [--first-answers] [--queue-build-only]";
const OPTIONS = ["--ratings", "--first-answers", "--queue-build-only"];
const DEFAULT_FILE = "Property Owners Spec - fake.txt";

// The file, or undefined for the default. --ratings adds the step of the rating. --first-answers takes the first answer of each
// decision (spec-live/policy.ts). --queue-build-only takes a place in the queue of heavy commands for the build of the page only. pnpm gives a "--" before the arguments of some calls.
export function parseSpecArgs(args) {
  const files = args.filter((one) => one !== "--" && !OPTIONS.includes(one));
  if (files.length > 1 || files.some((one) => one.startsWith("-"))) throw new Error(`Give one file, or no file. ${SPEC_LIVE_USAGE}`);
  return { file: files[0], hasRatings: args.includes("--ratings"), policy: args.includes("--first-answers") ? "first" : "careful", isQueued: args.includes("--queue-build-only") };
}

export function nextFolder(names, date) {
  const start = `spec-live-${date}-`;
  const numbers = names.filter((name) => name.startsWith(start)).map((name) => Number(name.slice(start.length))).filter(Number.isInteger);
  return `${start}${Math.max(0, ...numbers) + 1}`;
}

// deps: { args, env, cwd, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, run, log, error }, as in mainLive. A relative
// file is relative to cwd, the folder of the shell. The result is the exit code.
export async function mainSpecLive(deps) {
  const { args, env, cwd, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, run, log, error } = deps;
  const token = lookup();
  if (!token) {
    error(NO_TOKEN_TEXT);
    return 1;
  }
  let file;
  let folder;
  let given;
  try {
    const common = gitCommonDir();
    if (!isAbsolute(common)) throw new Error("The common git folder must be an absolute path.");
    const inputs = join(dirname(common), "inputs");
    given = parseSpecArgs(args);
    file = given.file === undefined ? join(inputs, DEFAULT_FILE) : resolve(cwd, given.file);
    if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`No file at ${file}. ${SPEC_LIVE_USAGE}`);
    const root = join(inputs, "eval-runs");
    checkRunsDir({ dir: root, workTreeRoots: workTreeRoots(), isIgnored });
    mkdirSync(root, { recursive: true });
    folder = join(root, nextFolder(readdirSync(root), localDate(now())));
    mkdirSync(folder);
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
  const bin = (name) => join(packageDir, "node_modules", ".bin", name);
  const plain = childEnv(env);
  log(`Start-to-end run on ${basename(file)}. The results go to ${folder}.`);
  const build = [bin("vite"), "build", "--outDir", "e2e/.dist", "--emptyOutDir"];
  const [command, ...rest] = given.isQueued ? [join(packageDir, "..", ".agent", "tools", "run-heavy.sh"), "--", ...build] : build;
  const built = await run(command, rest, plain);
  if (built !== 0) return built;
  const xdg = join(packageDir, ".wrangler", "xdg");
  mkdirSync(xdg, { recursive: true });
  return run(bin("playwright"), ["test", "-c", "e2e/spec-live.config.ts"], {
    ...plain,
    ASSIST_E2E_AI_MODE: "watch",
    ASSIST_E2E_SPEC_FILE: file,
    ASSIST_E2E_SPEC_DIR: folder,
    ASSIST_E2E_SPEC_RATINGS: given.hasRatings ? "1" : "",
    ASSIST_E2E_SPEC_POLICY: given.policy,
    ASSIST_E2E_LIVE_TOKEN: token,
    ASSIST_E2E_LIVE_ACCOUNT: SANDPIT_ACCOUNT_ID,
    ASSIST_E2E_LIVE_XDG: xdg,
  });
}
