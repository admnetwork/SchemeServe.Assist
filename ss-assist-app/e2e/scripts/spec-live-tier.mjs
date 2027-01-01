// The launcher of the start-to-end run of "Build from a specification", without its side effects at import, so that
// e2e/scripts/spec-live-tier.test.ts can run it with no keychain and no child process. See spec-live.mjs.
// The token goes to Playwright in its env only, as in live-tier.mjs. No function here prints or writes it.

import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { SANDPIT_ACCOUNT_ID } from "../../scripts/dev-env.mjs";
import { checkRunsDir, childEnv, localDate, NO_TOKEN_TEXT } from "./live-tier.mjs";
import { limitMinutesOf } from "./spec-live-limit.mjs";

export const SPEC_LIVE_USAGE = "Usage: pnpm e2e:spec-live [<file> ...] [--no-ratings] [--first-answers] [--queue-build-only] [--replies <results folder>]";
const OPTIONS = ["--no-ratings", "--first-answers", "--queue-build-only"];

const REPLIES = "--replies";

// The folder with the replies of an earlier run: the one in its results folder, or the folder itself.
function repliesFolder(given) {
  const own = join(given, "replies");
  const folder = existsSync(own) ? own : given;
  if (!existsSync(folder) || !statSync(folder).isDirectory() || !readdirSync(folder).some((name) => name.endsWith(".json"))) throw new Error(`No saved replies in ${given}. ${SPEC_LIVE_USAGE}`);
  return folder;
}

// The files, or none for the default ones. --no-ratings leaves out the rating. --first-answers takes the first answer of each decision
// (spec-live/policy.ts). --queue-build-only takes a place in the queue of heavy commands for the build of the page only. pnpm gives a "--"
// before the arguments of some calls. --replies gives the run the saved replies of an earlier run (spec-live/model-calls.ts).
export function parseSpecArgs(args) {
  const at = args.indexOf(REPLIES);
  const replies = at < 0 ? undefined : args[at + 1];
  if (at >= 0 && (replies === undefined || replies.startsWith("-") || args.lastIndexOf(REPLIES) !== at)) throw new Error(`${REPLIES} needs one folder. ${SPEC_LIVE_USAGE}`);
  const files = args.filter((one, index) => one !== "--" && !OPTIONS.includes(one) && (at < 0 || (index !== at && index !== at + 1)));
  if (files.some((one) => one.startsWith("-"))) throw new Error(`Unknown option. ${SPEC_LIVE_USAGE}`);
  return { files, hasRatings: !args.includes("--no-ratings"), policy: args.includes("--first-answers") ? "first" : "careful", isQueued: args.includes("--queue-build-only"), ...(replies === undefined ? {} : { replies }) };
}

// Two specifications of different kinds of insurance, so that no run looks at one text only. The second one has no headings and no tables.
export const defaultFiles = (inputs, packageDir) => [join(inputs, "Property Owners Spec - fake.txt"), join(packageDir, "eval", "e4", "second", "specification.txt")];

export function nextFolder(names, date) {
  const start = `spec-live-${date}-`;
  const numbers = names.filter((name) => name.startsWith(start)).map((name) => Number(name.slice(start.length))).filter(Number.isInteger);
  return `${start}${Math.max(0, ...numbers) + 1}`;
}

// deps: { args, env, cwd, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, run, log, error }, as in mainLive. A relative
// file is relative to cwd, the folder of the shell. All files use one build of the page. They run one after the other, and a run that fails
// does not stop the next one. The result is the exit code: 0 when each run is complete.
export async function mainSpecLive(deps) {
  const { args, env, cwd, lookup, gitCommonDir, workTreeRoots, isIgnored, now, packageDir, run, log, error } = deps;
  const token = lookup();
  if (!token) {
    error(NO_TOKEN_TEXT);
    return 1;
  }
  let files;
  let root;
  let given;
  let replies = "";
  try {
    const common = gitCommonDir();
    if (!isAbsolute(common)) throw new Error("The common git folder must be an absolute path.");
    const inputs = join(dirname(common), "inputs");
    given = parseSpecArgs(args);
    // childEnv passes the limit on. A bad one stops here, before the build of the page.
    limitMinutesOf(env);
    files = given.files.length === 0 ? defaultFiles(inputs, packageDir) : given.files.map((one) => resolve(cwd, one));
    // Each file is there before the first call of the model.
    for (const file of files) if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`No file at ${file}. ${SPEC_LIVE_USAGE}`);
    if (given.replies !== undefined) replies = repliesFolder(resolve(cwd, given.replies));
    root = join(inputs, "eval-runs");
    checkRunsDir({ dir: root, workTreeRoots: workTreeRoots(), isIgnored });
    mkdirSync(root, { recursive: true });
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
  const bin = (name) => join(packageDir, "node_modules", ".bin", name);
  const plain = childEnv(env);
  const build = [bin("vite"), "build", "--outDir", "e2e/.dist", "--emptyOutDir"];
  const [command, ...rest] = given.isQueued ? [join(packageDir, "..", ".agent", "tools", "run-heavy.sh"), "--", ...build] : build;
  const built = await run(command, rest, plain);
  if (built !== 0) return built;
  const xdg = join(packageDir, ".wrangler", "xdg");
  mkdirSync(xdg, { recursive: true });
  const ends = [];
  for (const [index, file] of files.entries()) {
    const folder = join(root, nextFolder(readdirSync(root), localDate(now())));
    mkdirSync(folder);
    log(`Run ${index + 1} of ${files.length} on ${file}. The results go to ${folder}.`);
    const code = await run(bin("playwright"), ["test", "-c", "e2e/spec-live.config.ts"], {
      ...plain,
      ASSIST_E2E_AI_MODE: "watch",
      ASSIST_E2E_SPEC_FILE: file,
      ASSIST_E2E_SPEC_DIR: folder,
      ASSIST_E2E_SPEC_RATINGS: given.hasRatings ? "1" : "0",
      ASSIST_E2E_SPEC_POLICY: given.policy,
      ASSIST_E2E_SPEC_REPLIES: replies,
      ASSIST_E2E_LIVE_TOKEN: token,
      ASSIST_E2E_LIVE_ACCOUNT: SANDPIT_ACCOUNT_ID,
      ASSIST_E2E_LIVE_XDG: xdg,
    });
    ends.push({ code, text: `${code === 0 ? "complete" : "FAILED  "}  ${basename(file)}: ${join(folder, "overview.txt")}` });
  }
  log(ends.map(({ text }) => text).join("\n"));
  return ends.find(({ code }) => code !== 0)?.code ?? 0;
}
