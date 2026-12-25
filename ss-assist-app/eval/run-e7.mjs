// E7: the chat on the real model, with a made-up scheme. Run it with Node 22 from ss-assist-app/: pnpm eval:e7 [options].
// Start the eval Worker first: pnpm eval:worker. Do not run it beside another evaluation. eval/e7/README.md has the measures.
//
//   --out <folder>      Required for a run. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//   --runs <n>          Runs of each case. Default 3, because the worst of three runs counts (docs/model-quality.md).
//   --mode <mode>       fast or deep. Default fast.
//   --effort <effort>   max, high, or low in place of the effort of the mode.
//   --only <ids>        Case ids with commas between them.
//   --base <url>        The eval Worker on localhost. Default http://localhost:8790.
//   --interval-ms <n>   The time between the starts of two model calls. Default 3200, for the limit of 20 requests a minute.
//   --dry-run           Count the replies that this command would ask for. It makes no model call.
//   --score             Score the saved replies in --out again. It makes no model call.
//   --key <file> --reply <file> [--reply <file>]
//                       Score saved replies about a real scheme against its key. It makes no model call. Both stay in inputs/.
//
// The folder gets results.jsonl (one line for each reply, with the whole text), prompt.txt, summary.json,
// read.md (the replies that need a verdict, each failure, and 15 passes), and to-read.json (the list for verdicts.json). The same command again asks only for the missing replies, and it keeps each older
// line. A reply of a case that changed does not count. corrections.json in the folder can hold the count of changes of a person, such as
// {"quick-tour run 1": 2}. The exit code is 1 while the summary is not complete.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const text = { type: "string" };
const { values } = parseArgs({
  options: { runs: { ...text, default: "3" }, mode: { ...text, default: "fast" }, effort: text, only: text, base: { ...text, default: "http://localhost:8790" }, "interval-ms": { ...text, default: "3200" }, out: text, "dry-run": { type: "boolean" }, score: { type: "boolean" }, key: text, reply: { ...text, multiple: true } },
});
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!["fast", "deep"].includes(values.mode) || !/^http:\/\/localhost:\d+$/.test(values.base) || !/^[1-9]\d?$/.test(values.runs) || !/^\d{1,6}$/.test(values["interval-ms"])) stop("Give a mode of fast or deep, runs of 1 to 99, an interval in milliseconds, and a base on localhost.");
if (values.effort !== undefined && !["max", "high", "low"].includes(values.effort)) stop("The effort is max, high, or low.");
if ((values.key === undefined) !== (values.reply === undefined)) stop("Give --key and --reply together.");
if (values.key === undefined && !values.out) stop("Give --out.");
// More than one reply at a time, because the model is slow. The interval keeps the run below the limit.
const AT_ONCE = 4;
const readText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { E7_CASES, inputOf, isResult, keyText, loadKey, loadVerdicts, readText: textToRead, runCase, settingsText, summaryOf, summaryText, toReadOf } = await server.ssrLoadModule("/eval/e7/run.ts");
  if (values.key !== undefined) {
    const key = loadKey(values.key, readText);
    const replies = values.reply.map((path) => ({ name: basename(path), text: readText(path) ?? "" }));
    const empty = replies.filter((reply) => reply.text.trim() === "").map(({ name }) => name);
    if (empty.length > 0) throw new Error(`These reply files are missing or empty: ${empty.join(", ")}. This is not a pass.`);
    console.log(keyText(key, replies));
  } else {
    const only = values.only?.split(",");
    const unknown = only?.filter((id) => !E7_CASES.some((item) => item.id === id)) ?? [];
    if (unknown.length > 0) throw new Error(`E7 has no case ${unknown.join(", ")}.`);
    const cases = E7_CASES.filter(({ id }) => !only || only.includes(id));
    const runs = Number(values.runs);
    const file = (name) => join(values.out, name);
    const linesNow = () => (readText(file("results.jsonl")) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    if (!values.score) {
      const done = new Set(linesNow().filter(isResult).map(({ id, run, input }) => JSON.stringify([id, run, input])));
      const jobs = Array.from({ length: runs }, (_, n) => n + 1).flatMap((run) => cases.map((item) => [item, run])).filter(([item, run]) => !done.has(JSON.stringify([item.id, run, inputOf(item)])));
      const settings = settingsText(values.mode, values.effort);
      const before = readText(file("prompt.txt"));
      if (before !== undefined && before !== settings) throw new Error("The folder holds replies of another prompt, scheme, date, mode, or effort. Use a new folder.");
      console.log(`${jobs.length} replies to ask for, of ${cases.length * runs}.`);
      if (!values["dry-run"]) {
        const { refuseOtherRuns } = await server.ssrLoadModule("/eval/active-runs.ts");
        refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
        mkdirSync(values.out, { recursive: true });
        writeFileSync(file("prompt.txt"), settings);
        let nextStart = 0;
        const ready = async () => {
          const start = Math.max(Date.now(), nextStart);
          nextStart = start + Number(values["interval-ms"]);
          if (start > Date.now()) await new Promise((go) => setTimeout(go, start - Date.now()));
        };
        const worker = async () => {
          for (let job = jobs.shift(); job; job = jobs.shift()) {
            const result = await runCase(job[0], values.mode, job[1], values.base, { effort: values.effort, ready });
            appendFileSync(file("results.jsonl"), `${JSON.stringify(result)}\n`);
            const failed = result.checks.filter(({ state }) => state === "fail").map(({ name }) => name);
            console.log(`${result.id} ${job[1]}: ${(result.totalMs / 1000).toFixed(1)} s, ${result.modelCalls} model calls${result.error ? `, ${result.error}` : ""}${failed.length > 0 ? `, failed: ${failed.join("; ")}` : ""}`);
          }
        };
        await Promise.all(Array.from({ length: AT_ONCE }, worker));
      }
    }
    if (!values["dry-run"]) {
      const lines = linesNow();
      if (lines.length === 0) throw new Error(`The folder ${values.out} has no replies, so there is no score.`);
      const verdicts = loadVerdicts(readText(file("verdicts.json")));
      const corrections = readText(file("corrections.json"));
      const summary = summaryOf(lines, cases, runs, { verdicts, ...(corrections === undefined ? {} : { corrections: JSON.parse(corrections) }) });
      writeFileSync(file("summary.json"), JSON.stringify(summary, null, 2));
      writeFileSync(file("read.md"), textToRead(lines, cases, runs, verdicts));
      writeFileSync(file("to-read.json"), JSON.stringify(toReadOf(lines, cases, runs, verdicts), null, 2));
      console.log(summaryText(summary));
      console.log(`Read ${file("read.md")}: the replies that need a verdict, each failure, and a sample of the passes.`);
      if (!summary.complete) process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await server.close();
}
