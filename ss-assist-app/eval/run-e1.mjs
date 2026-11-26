// The E1 runner. Run it with Node 22 from ss-assist-app/: npm run eval:e1 -- [options]
// Start the eval Worker first: npm run eval:worker. See README.md, "Run E1".
//
// Options:
//   --base <url>         The eval Worker. Default http://localhost:8790. Only an http URL on localhost.
//   --methods <names>    A comma list of tools:strict-off, tools:strict-on, response_format:strict-off,
//                        response_format:strict-on, json, or a bare method name. Default: all but
//                        tools:strict-on, which hangs. Name it to run it.
//   --interval-ms <ms>   The least time between the starts of two calls. Default 3000, which is the least allowed.
//   --max-setup-errors <n>  Stop after n setup errors in a row (rate-limited, unavailable, failed, no-binding).
//                        Default 3.
//   --out <folder>       The output folder. Default inputs/eval-runs/<YYYY-MM-DD>/ in the repo root.
//
// The output folder gets e1.jsonl (one line for each result, appended as it arrives) and summary.json.
// A second run with the same folder resumes: it skips each case and configuration pair that has a model result
// (a value or a bad-reply) in e1.jsonl.
// Git ignores inputs/. Never commit a results file.
//
// The core is eval/runner.ts. Node cannot import TypeScript with extensionless imports and JSON imports, so this
// script loads runner.ts through the Vite dev server API (createServer and ssrLoadModule). Vite is already a
// dev dependency, so the runner needs no new package.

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

async function loadRunner() {
  const server = await createServer({
    root: packageDir,
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return { runner: await server.ssrLoadModule("/eval/runner.ts"), close: () => server.close() };
  } catch (error) {
    await server.close();
    throw error;
  }
}

async function main() {
  const { runner, close } = await loadRunner();
  try {
    const args = runner.parseRunArgs(process.argv.slice(2));
    const outDir = args.outDir === undefined ? join(repoRoot, "inputs", "eval-runs", today()) : resolve(process.cwd(), args.outDir);
    mkdirSync(outDir, { recursive: true });
    const resultsFile = join(outDir, "e1.jsonl");
    const summaryFile = join(outDir, "summary.json");
    const { cases, set, nameIndex, lookups, lookupIds } = runner.loadE1();
    const existing = runner.readLines(existsSync(resultsFile) ? readFileSync(resultsFile, "utf8") : "");

    console.log(`e1: ${args.configurations.length} configurations, ${cases.length} cases, results in ${outDir}`);
    const lines = await runner.runE1({
      baseUrl: args.baseUrl,
      configurations: args.configurations,
      cases,
      existing,
      fetch: (url, init) => fetch(url, init),
      now: () => Date.now(),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      append: (text) => appendFileSync(resultsFile, text),
      progress: (text) => console.log(text),
      promptHash: await runner.e1PromptHash(set, lookups),
      intervalMs: args.intervalMs,
      maxSetupErrors: args.maxSetupErrors,
    });

    const summary = runner.summarize(lines, args.configurations, cases, set, nameIndex, lookupIds);
    writeFileSync(summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`e1: wrote ${summaryFile}`);
  } finally {
    await close();
  }
}

main().catch((error) => {
  // The runner throws fixed text only.
  console.error(error instanceof Error ? error.message : "The E1 run failed.");
  process.exitCode = 1;
});
