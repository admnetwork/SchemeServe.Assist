// The run of the call that compares the rules with the whole specification, on the real model (slice 18). Run it with Node 22 from
// ss-assist-app/. Start the eval Worker first: pnpm eval:worker. eval/e4/README.md, "The texts that disagree", has the steps.
//
//   pnpm eval:e4:opposites [--rules <folder>]... [--effort <max|high>] [--out <folder>] [--base <url>] [--dry-run]
//
//   --rules <folder>   A saved rules run of E4 (pnpm eval:e4:rules). Give it one time for each run. With none, only the kennels run.
//   --effort <value>   max or high. Default: both.
//   --out <folder>     The output folder. Default e4-<YYYY-MM-DD>-opposites. The same folder again goes on with a run that stopped.
//   --base <url>       The eval Worker on localhost. Default http://localhost:8790.
//   --dry-run          Prints each run with its size. It makes no call and writes no file.
//
// A folder with no "/" is in inputs/eval-runs/ of the primary checkout, also when this script runs in a worktree. Git ignores inputs/.
// The output folder gets e4-opposites.jsonl (one line for each run, with the replies), e4-opposites-summary.json (the report), and
// e4-opposites-pairs.txt (the pairs for a reader who must not know the effort).

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function runsDir() {
  const gitDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: packageDir, encoding: "utf8" }).trim();
  return join(dirname(gitDir), "inputs", "eval-runs");
}
const folderOf = (value) => (value.includes("/") ? resolve(process.cwd(), value) : join(runsDir(), value));
const today = () => new Date().toLocaleDateString("sv-SE");
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

async function main() {
  const server = await createServer({
    root: packageDir,
    configFile: false, logLevel: "silent", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { readOppositesArgs, runOppositesEval } = await server.ssrLoadModule("/eval/e4/opposites/run.ts");
    const args = readOppositesArgs(process.argv.slice(2));
    const outDir = folderOf(args.out ?? `e4-${today()}-opposites`);
    console.log(`Output: ${outDir}`);
    await runOppositesEval({ ...args, rules: args.rules.map(folderOf) }, outDir, {
      fetch: (url, init) => fetch(url, init),
      now: () => Date.now(),
      progress: (text) => console.log(text),
      read,
      append: (path, text) => {
        mkdirSync(dirname(path), { recursive: true });
        appendFileSync(path, text);
      },
      write: (path, text) => {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
      },
      processes: () => execFileSync("ps", ["-ww", "-eo", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
      ownPid: process.pid,
    });
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "The run failed.");
  process.exitCode = 1;
});
