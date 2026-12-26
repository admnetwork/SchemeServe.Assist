// The E1, E3, E4, E5, and E6 runner. Run it with Node 22 from ss-assist-app/: pnpm eval:e1 [options], pnpm eval:e3
// [options], pnpm eval:e4 [options], pnpm eval:e5 [options], or pnpm eval:e6 [options]. Start the eval Worker first:
// pnpm eval:worker. See README.md, "Run E1", "Run E5", and "Run E6", eval/e3/README.md, "Run E3", and
// eval/e4/README.md, "Run E4".
//
// Options:
//   --set <name>         e1, e3, e4, e5, or e6. Default e1. pnpm eval:e3 gives --set e3, pnpm eval:e4 gives --set e4,
//                        pnpm eval:e5 gives --set e5, and pnpm eval:e6 gives --set e6.
//   --path chat          E1 or E6 only. With E1, the chat of the product gets each request first. The words that its tool sends then go to
//                        the E1 call. The words go to e1-chat-words.jsonl, and the results to e1-chat.jsonl and
//                        e1-chat-summary.json. The default method is then response_format:strict-on.
//                        With --set e6, the chat gives the reply of each case. The lines go to e6-chat.jsonl, and the
//                        totals to e6-chat-summary.json.
//   --cases parts        E1 only. Runs the 10 cases of eval/e1/parts.json in place of the E1 set. It works with --path chat.
//   --base <url>         The eval Worker. Default http://localhost:8790. Only an http URL on localhost.
//   --methods <names>    A comma list of tools:strict-off, tools:strict-on, response_format:strict-off,
//                        response_format:strict-on, json, or a bare method name. Default: all but
//                        tools:strict-on, which hangs. Name it to run it. With --set e6, the name clef
//                        runs Clef on the status cases. The E6 default is the GLM default and clef.
//                        With --set e3, the names clef and clef-flash run each model on the misfits and gates.
//                        The E3 default is response_format:strict-on, clef, and clef-flash.
//                        --set e4 takes response_format:strict-on only, the method of the act route.
//   --interval-ms <ms>   The least time between the starts of two calls. Default 3000, which is the least allowed.
//   --max-setup-errors <n>  Stop after n setup errors in a row (rate-limited, unavailable, failed, no-binding).
//                        Default 3.
//   --out <folder>       The output folder. Default inputs/eval-runs/<YYYY-MM-DD>/ in the repo root.
//   --question-set <file>  E3 only. The reply of GET /questionsets/{id} for the E3 scheme. The UI export does not
//                        parse. Default inputs/questionset-175267-dev-api.json.
//   --lookups <file>     E3 only. A JSON list of saved GET /datalookups/{id} replies. Default inputs/e3-lookups.json.
//                        With no file, the run names each lookup not read and gives Clef no call on its items.
//   --effort <value>     E3 only. The reasoning effort of GLM 5.3 on each extract call and each unit: max, high, or
//                        low. Clef calls never get it. With no --effort, the calls send none and the model default max
//                        applies. The effort is part of the input hash, so a run at another effort needs a new --out.
//                        Each line records the effort, or null when the call sent none.
//   --spec <name>        E4 only. The specification: tables (default), plain, or plain-pdf. The two plain ones have files and a
//                        default folder of their own (eval/e4/README.md, "The specification in plain language").
//   --unit-questions <n>  E3 only. The most questions of a mapping unit, or none for no limit. The default is the size of the
//                        product. The runs to 2026-12-24 have 40. Another size needs a new --out.
//   --clean yes          E3 only (slice 13 Task 44). The model gets a clean copy of each submission. Code puts the real values
//                        back, and the scorer uses the same answer key. It needs --methods response_format:strict-on and a new
//                        --out. e3-summary.json then has notRestored: the answers of each case that stay open.
//   --cases <ids>        E3 only. A comma list of case ids, such as e3-s3. The run has these cases only.
//   --score <folders>    E3 only. Scores the saved replies of a run again, with no model call. It needs the other options of the run
//                        and another folder in --out. A reply counts when the inputs of its case are the same now. With a comma list
//                        of folders, one summary covers them, and each case comes from one folder. notScored in the summary names
//                        the cases with no such reply.
//   No set starts while vitest, Playwright, or another evaluation runs. It reads the process list with ps.
//   E3 runs up to 4 calls in flight at one time. --interval-ms still spaces their starts.
//
// The output folder gets e1.jsonl (one line for each result, appended as it arrives) and summary.json for E1,
// e3.jsonl and e3-summary.json for E3, e4.jsonl and e4-summary.json for E4, e5.jsonl and e5-summary.json for E5, or
// e6.jsonl and e6-summary.json for E6.
// The line format is the same for each set. The summary format is the same for each set but E4 (eval/e4/README.md).
// A second run with the same folder resumes: it skips each case and configuration pair that has a model result
// (a value or a bad-reply) in the .jsonl file of the set.
// Git ignores inputs/. Never commit a results file.
//
// The core is eval/runner.ts. Node cannot import TypeScript with extensionless imports and JSON imports, so this
// script loads runner.ts through the Vite dev server API (createServer and ssrLoadModule). Vite is already a
// dev dependency, so the runner needs no new package.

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
    if (args.set === "e3") {
      args.questionSet = resolve(process.cwd(), args.questionSet ?? join(repoRoot, "inputs", runner.E3_DEFAULT_QUESTION_SET));
      if (args.score !== undefined) args.score = args.score.map((folder) => resolve(process.cwd(), folder));
      args.lookups = resolve(process.cwd(), args.lookups ?? join(repoRoot, "inputs", runner.E3_DEFAULT_LOOKUPS));
    }
    const outDir = args.outDir === undefined ? join(repoRoot, "inputs", "eval-runs", args.spec === undefined || args.spec === "tables" ? today() : `${today()}-e4-${args.spec}`) : resolve(process.cwd(), args.outDir);
    mkdirSync(outDir, { recursive: true });
    await runner.runCommand(args, outDir, {
      fetch: (url, init) => fetch(url, init),
      now: () => Date.now(),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      progress: (text) => console.log(text),
      read: (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
      append: (path, text) => appendFileSync(path, text),
      write: (path, text) => writeFileSync(path, text),
      processes: processList,
      ownPid: process.pid,
    });
  } finally {
    await close();
  }
}

main().catch((error) => {
  // The runner throws fixed text only.
  console.error(error instanceof Error ? error.message : "The run failed.");
  process.exitCode = 1;
});
