// The chat probe of slice 13 Task 5. Run it with Node 22 from ss-assist-app/: pnpm eval:chat-probe [options].
// Start the eval Worker first: pnpm eval:worker. Run the probe alone: it does not start beside vitest, Playwright, or
// another evaluation. It uses made-up scheme text only.
//
// Options:
//   (none)               The full run: 5 runs at each of max, high, and low. Each run has one answer and one conversation
//                        with about 4 calls. Run 1 also has one answer without stream_options for each effort.
//   --smoke              One short call for each effort.
//   --long               One long reply at max, to show that a stream runs past 235 seconds.
//   --runs <n>           The number of runs. Default 5 for the full run, and 1 for --smoke and --long.
//   --limit-s <s>        The time limit of each call in seconds. Default 300, and 1200 with --long.
//   --interval-ms <ms>   The least time between the starts of two calls. Default 3500, which is the least allowed.
//   --retry-failed       Send each saved failed call again. Without it, a failed call stays failed.
//   --base <url>         The eval Worker. Default http://localhost:8790. Only an http URL on localhost.
//   --out <folder>       The output folder. Default inputs/eval-runs/<YYYY-MM-DD>-chat-probe/ in the repo root.
//
// The output folder gets chat-probe.jsonl (one line for each call), raw/<call id>.jsonl (the raw stream parts of each call),
// chat-probe-summary.json, and chat-probe-summary.md. A second run with the same folder continues, and the three kinds
// of run can share one folder. Git ignores inputs/. Never commit a results file.
//
// The core is eval/chat-probe-runner.ts. This script loads it through the Vite dev server API, as eval/run-e1.mjs does.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageDir, "..");

function today() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function processList() {
  try {
    return execFileSync("ps", ["-ww", "-eo", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch {
    throw new Error("The runner cannot read the process list with ps, so it cannot tell whether another test run is active.");
  }
}

async function main() {
  const server = await createServer({
    root: packageDir,
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const runner = await server.ssrLoadModule("/eval/chat-probe-runner.ts");
    const args = runner.parseProbeArgs(process.argv.slice(2));
    const outDir = args.outDir === undefined ? join(repoRoot, "inputs", "eval-runs", `${today()}-chat-probe`) : resolve(process.cwd(), args.outDir);
    mkdirSync(join(outDir, "raw"), { recursive: true });
    const summary = await runner.runProbe(args, outDir, {
      fetch: (url, init) => fetch(url, init),
      now: () => performance.now(),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      progress: (text) => console.log(text),
      read: (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
      append: (path, text) => appendFileSync(path, text),
      write: (path, text) => writeFileSync(path, text),
      processes: processList,
      ownPid: process.pid,
    });
    console.log(`\n${runner.summaryText(summary)}\nOutput: ${outDir}`);
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  // The runner throws fixed text only.
  console.error(error instanceof Error ? error.message : "The run failed.");
  process.exitCode = 1;
});
