// Runs the unit tests that the changes of this branch can reach: `pnpm test:changed`. It needs no queue, because it uses
// few workers. The full suite runs once for main, in `pnpm gate`.
//
//   pnpm test:changed [--base <ref>] [--list]
//
// vitest finds the tests that import a changed file. It cannot see two kinds of link, so this script adds them:
// 1. A file that a test or a helper reads as text, such as a fixture or a CSS file. The script adds each file that names it.
// 2. A test that lists the source tree with readdir or import.meta.glob. These guards run each time.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { freemem } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CODE = /\.(ts|tsx|mjs|js)$/;
const TEST = /\.test\.(ts|tsx|mjs)$/;
const LISTS_TREE = /readdir(Sync)?\(|import\.meta\.glob/;
const READS_FILE = /readFile(Sync)?\(|\?raw/;
// A change to one of these can change each test.
const REACHES_ALL = new Set(["package.json", "pnpm-lock.yaml", "tsconfig.json", "vitest.config.ts", "test/no-native-canvas.ts"]);
const MIN_FREE_MB = 3000;
// More test files than this is a heavy run, so it goes in the queue.
const MAX_FILES = 250;

/** Selects the files to give to `vitest related`. `sources` maps each code file of the package to its text. */
export function selectFiles(changed, sources) {
  const all = changed.filter((file) => REACHES_ALL.has(file));
  const files = new Set([...sources].filter(([file, text]) => TEST.test(file) && LISTS_TREE.test(text)).map(([file]) => file));
  for (const file of changed) {
    const code = CODE.test(file);
    if (code && sources.has(file)) files.add(file);
    const name = path.basename(file);
    // A test can build the name of a guide from its folder: `schemeserve-rules/${name}`.
    const folder = /^docs\/(.+\/)/.exec(file)?.[1];
    for (const [source, text] of sources) {
      if (!REACHES_ALL.has(source) && (text.includes(name) || (folder && text.includes(folder))) && (!code || READS_FILE.test(text))) files.add(source);
    }
  }
  return { all, files: [...files].sort() };
}

/** Counts the test files that vitest selects, without a run. */
async function countTests(root, files) {
  const { createVitest } = await import("vitest/node");
  const vitest = await createVitest("test", { root, watch: false, related: files.map((file) => path.join(root, file)) });
  try {
    return (await vitest.getRelevantTestSpecifications()).length;
  } finally {
    await vitest.close();
  }
}

async function main(args) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const git = (...rest) => execFileSync("git", rest, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const lines = (text) => text.split("\0").filter(Boolean);
  const at = args.indexOf("--base");
  const base = git("merge-base", at === -1 ? "main" : args[at + 1], "HEAD").trim();
  const untracked = lines(git("ls-files", "-z", "--others", "--exclude-standard"));
  // Some tests read a guide in docs/ of the repo, such as docs/schemeserve-rules.md. No test reads a spec.
  const docs = lines(git("diff", "-z", "--name-only", "--no-renames", base, "--", ":/docs", ":(top,exclude)docs/specs"));
  const changed = [...lines(git("diff", "-z", "--name-only", "--no-renames", "--relative", base)), ...untracked, ...docs];
  if (changed.length === 0) {
    console.log("test:changed: this branch changes no file of the package.");
    return 0;
  }
  const code = [...lines(git("ls-files", "-z")), ...untracked].filter((file) => CODE.test(file) && existsSync(path.join(root, file)));
  const { all, files } = selectFiles(changed, new Map(code.map((file) => [file, readFileSync(path.join(root, file), "utf8")])));
  if (all.length > 0) {
    console.error(`test:changed: ${all.join(", ")} can change each test. No test ran. Run the full suite in the queue: pnpm test.`);
    return 3;
  }
  const count = await countTests(root, files);
  console.log(`test:changed: ${changed.length} changed files since ${base.slice(0, 8)} reach ${count} test files.`);
  if (args.includes("--list")) {
    console.log(files.join("\n"));
    return 0;
  }
  if (count > MAX_FILES && !process.env.HARNESS_HEAVY_HELD) {
    console.error(`test:changed: more than ${MAX_FILES} test files is a heavy run. No test ran. Run this command through run-heavy.sh.`);
    return 3;
  }
  const free = Math.floor(freemem() / 1024 / 1024);
  if (free < MIN_FREE_MB) {
    console.error(`test:changed: only ${free} MB of memory is free. No test ran. Try again later, or use run-heavy.sh.`);
    return 75;
  }
  const workers = process.env.VITEST_MAX_WORKERS ?? "4";
  const vitest = path.join(root, "node_modules/vitest/vitest.mjs");
  const run = spawnSync(process.execPath, [vitest, "related", "--run", `--maxWorkers=${workers}`, ...files], { cwd: root, stdio: "inherit" });
  return run.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
