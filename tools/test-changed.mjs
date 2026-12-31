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
import { createRequire } from "node:module";
import { freemem } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CODE = /\.(ts|tsx|mjs|js)$/;
const TEST = /\.test\.(ts|tsx|mjs)$/;
const LISTS_TREE = /readdir(Sync)?\(|import\.meta\.glob/;
const READS_FILE = /readFile(Sync)?\(|\?raw/;
// A change to one of these can change each test.
const REACHES_ALL = new Set(["package.json", "pnpm-lock.yaml", "tsconfig.json", "vitest.config.ts", "test/no-native-canvas.ts", "test/fast-computed-style.ts", "test/no-empty-tables.ts"]);
// vitest runs each test when it gets one of these names. The tests do not load vite.config.ts, because vitest.config.ts exists.
const VITE_CONFIG = "vite.config.ts";
// The tools of this repo that have tests. vitest.config.ts includes these tests. Their paths start with ../tools/ here.
const TOOLS = [":(top,glob)tools/*.sh", ":(top,glob)tools/*.mjs"];
const MIN_FREE_MB = 3000;
// More test files than this is a heavy run, so it goes in the queue.
const MAX_FILES = 250;

const BY_NAME = "Run the test files of your change by name. The gate on main runs the rest.";

/** Selects the files to give to `vitest related`. `sources` maps each code file of the package to its text. */
export function selectFiles(changed, sources) {
  const all = changed.filter((file) => REACHES_ALL.has(file));
  const files = new Set([...sources].filter(([file, text]) => TEST.test(file) && LISTS_TREE.test(text)).map(([file]) => file));
  for (const file of changed) {
    const code = CODE.test(file);
    if (code && sources.has(file)) files.add(file);
    // Comments name code files and guides, so for those the name alone is not a link.
    const mentionOnly = code || file.endsWith(".md");
    const name = path.basename(file);
    // A test can build the name of a guide from its folder: `schemeserve-rules/${name}`.
    const folder = /^docs\/(.+\/)/.exec(file)?.[1];
    for (const [source, text] of sources) {
      if (!REACHES_ALL.has(source) && (text.includes(name) || (folder && text.includes(folder))) && (!mentionOnly || READS_FILE.test(text))) files.add(source);
    }
  }
  files.delete(VITE_CONFIG);
  return { all, files: [...files].sort() };
}

/** Says if two texts of package.json differ in more than the scripts. A script cannot change a unit test. */
export function packageReachesTests(before, after) {
  const rest = (text) => JSON.stringify({ ...JSON.parse(text), scripts: undefined });
  return rest(before) !== rest(after);
}

/** Counts the test files that vitest selects, without a run. */
async function countTests(root, files) {
  // tools/ has no node_modules, so take vitest from the package.
  const { createVitest } = await import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("vitest/node")).href);
  const vitest = await createVitest("test", { root, watch: false, related: files.map((file) => path.join(root, file)) });
  try {
    return (await vitest.getRelevantTestSpecifications()).length;
  } finally {
    await vitest.close();
  }
}

async function main(args) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../ss-assist-app");
  const git = (...rest) => execFileSync("git", rest, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const lines = (text) => text.split("\0").filter(Boolean);
  const at = args.indexOf("--base");
  const base = git("merge-base", at === -1 ? "main" : args[at + 1], "HEAD").trim();
  const untracked = lines(git("ls-files", "-z", "--others", "--exclude-standard", "--", ".", ...TOOLS));
  // Some tests read a guide in docs/ of the repo, such as docs/schemeserve-rules.md. No test reads a spec.
  const docs = lines(git("diff", "-z", "--name-only", "--no-renames", base, "--", ":/docs", ":(top,exclude)docs/specs"));
  const tools = lines(git("diff", "-z", "--name-only", "--no-renames", base, "--", ...TOOLS)).map((file) => `../${file}`);
  const changed = [...lines(git("diff", "-z", "--name-only", "--no-renames", "--relative", base)), ...untracked, ...tools, ...docs].filter(
    (file) => file !== "package.json" || packageReachesTests(git("show", `${base}:./package.json`), readFileSync(path.join(root, file), "utf8")),
  );
  if (changed.length === 0) {
    console.log("test:changed: this branch changes no file of the package and no tool.");
    return 0;
  }
  const code = [...lines(git("ls-files", "-z", "--", ".", ...TOOLS)), ...untracked].filter((file) => CODE.test(file) && existsSync(path.join(root, file)));
  const { all, files } = selectFiles(changed, new Map(code.map((file) => [file, readFileSync(path.join(root, file), "utf8")])));
  if (all.length > 0) {
    console.error(`test:changed: ${all.join(", ")} can change each test. No test ran. ${BY_NAME}`);
    return 3;
  }
  const count = await countTests(root, files);
  console.log(`test:changed: ${changed.length} changed files since ${base.slice(0, 8)} reach ${count} test files.`);
  if (args.includes("--list")) {
    console.log(files.join("\n"));
    return 0;
  }
  if (count > MAX_FILES && !process.env.HARNESS_HEAVY_HELD) {
    console.error(`test:changed: more than ${MAX_FILES} test files is a heavy run. No test ran. ${BY_NAME}`);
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
