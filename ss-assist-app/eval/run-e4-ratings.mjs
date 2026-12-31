// The ratings run of E4 on the real model (slice 12 Part B Task 19). Run it with Node 22 from ss-assist-app/. Start the eval Worker first:
// pnpm eval:worker. eval/e4/README.md, "The ratings", has the steps.
//
//   pnpm eval:e4:ratings --build <folder> --effort <max|high> [--out <folder>] [--base <url>]
//   pnpm eval:e4:ratings --replay <folder> [--json]
//
//   --build <folder>   A finished run of E4 with the specification with tables. Its question set is the set of the ratings.
//   --effort <value>   max or high.
//   --out <folder>     The output folder. Default e4-<YYYY-MM-DD>-ratings-<effort>. The same folder again goes on with a run that stopped.
//   --base <url>       The eval Worker on localhost. Default http://localhost:8790.
//   --replay <folder>  Reads the saved replies of a ratings run again with the code of today. It makes no call and writes no file.
//   --json             With --replay: prints the whole report as JSON.
//
// A folder with no "/" is in inputs/eval-runs/ of the primary checkout, also when this script runs in a worktree. Git ignores inputs/.
// The output folder gets e4-ratings.jsonl (one line for each call, with the reply), e4-ratings-set.json (the question set), and
// e4-ratings-summary.json (the report).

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
    const { readRatingsArgs, replayedRatings, ratingsText, runRatings } = await server.ssrLoadModule("/eval/e4/ratings-run.ts");
    const args = readRatingsArgs(process.argv.slice(2));
    if (args.replay !== undefined) {
      const report = await replayedRatings(folderOf(args.replay), read);
      console.log(args.json ? JSON.stringify(report, null, 2) : ratingsText(report));
      return;
    }
    const outDir = folderOf(args.out ?? `e4-${today()}-ratings-${args.effort}`);
    console.log(`Output: ${outDir}`);
    await runRatings({ ...args, build: args.build === undefined ? undefined : folderOf(args.build) }, outDir, {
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
