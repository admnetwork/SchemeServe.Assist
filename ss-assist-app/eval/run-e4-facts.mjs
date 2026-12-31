// One suggestion call of E4 for the facts that a saved rules run lacks. Run it with Node 22 from ss-assist-app/. Start the eval Worker
// first: pnpm eval:worker. eval/e4/README.md, "The missing facts", has the steps.
//
//   pnpm eval:e4:facts --rules <folder> --out <folder> [--base <url>]
//
// A folder with no "/" is in inputs/eval-runs/ of the primary checkout, also when this script runs in a worktree. Git ignores inputs/.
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
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

async function main() {
  const server = await createServer({
    root: packageDir,
    configFile: false, logLevel: "silent", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { readFactsArgs, runFacts } = await server.ssrLoadModule("/eval/e4/facts-run.ts");
    const args = readFactsArgs(process.argv.slice(2));
    const out = folderOf(args.out);
    console.log(`Output: ${out}`);
    await runFacts({ ...args, rules: folderOf(args.rules), out }, {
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
