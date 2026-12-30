// The search of personal data in made-up documents on the real model (slice 13 Task 42). Run it with Node 22 from
// ss-assist-app/: pnpm eval:personal --out <folder> [options]. Start the eval Worker first: pnpm eval:worker. Do not run it
// beside another evaluation.
//
//   --out <folder>    Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//   --runs <n>        Runs of each document. Default 3, because the worst of three runs counts (docs/model-quality.md).
//   --only <names>    Document names with commas between them: presentation, notes, instruction, fleet.
//   --part-chars <n>  The most characters of one part, from 2000, or none for the whole document in one part. The default is
//                     the size of the product, 8000.
//   --effort <effort> max, high, or low in place of the effort of the product. The effort of a result is null without it.
//   --base <url>      The eval Worker on localhost. Default http://localhost:8790.
//
// The folder gets results.jsonl (one line for each document and run) and summary.json (the counts by kind for each run).
// measures of each line gives the tokens, the cost, and the time that a person waits (eval/measures.ts).
// One document at a time, with at most 4 calls at one time.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { runs: { type: "string", default: "3" }, only: { type: "string" }, "part-chars": { type: "string" }, effort: { type: "string" }, base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
if (!values.out || !/^[1-9]\d?$/.test(values.runs) || !/^http:\/\/localhost:\d+$/.test(values.base)) throw new Error("Give --out, runs of 1 to 99, and a base on localhost.");
if (values.effort !== undefined && !["max", "high", "low"].includes(values.effort)) throw new Error("The effort is max, high, or low.");

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { refuseOtherRuns } = await server.ssrLoadModule("/eval/active-runs.ts");
  refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
  const { costText, readPartChars, runDocument, sendTo, totalOf, DOCUMENT_NAMES } = await server.ssrLoadModule("/eval/personal/run.ts");
  const names = values.only?.split(",") ?? DOCUMENT_NAMES;
  if (!names.every((name) => DOCUMENT_NAMES.includes(name))) throw new Error(`The documents are: ${DOCUMENT_NAMES.join(", ")}.`);
  const partChars = readPartChars(values["part-chars"]);
  mkdirSync(values.out, { recursive: true });
  const summary = [];
  for (let run = 1; run <= Number(values.runs); run += 1) {
    const scores = [];
    for (const name of names) {
      const result = await runDocument(name, run, sendTo(values.base, values.effort), partChars);
      scores.push(result.score);
      appendFileSync(join(values.out, "results.jsonl"), `${JSON.stringify({ ...result, effort: values.effort ?? null })}\n`);
      const { score, calls, parts, measures } = result;
      const sum = (key) => Object.values(score.byKind).reduce((total, count) => total + count[key], 0);
      console.log(`${name} ${run}: ${sum("found")} found, ${sum("missed")} missed, ${sum("wrong")} wrong, ${score.refused} refused quotes, ${score.notChecked} of ${parts} parts not checked, ${calls.length} calls, slowest ${Math.max(0, ...calls.map((call) => call.seconds))} s, ${costText(measures)}`);
      for (const { kind, value, part } of score.missed) console.log(`  missed${part ? " in part" : ""} ${kind}: ${value}`);
      for (const { kind, value } of score.wrong) console.log(`  wrong ${kind}: ${value}`);
      for (const { kind, quote } of result.refused) console.log(`  refused ${kind}: ${quote}`);
    }
    const byKind = totalOf(scores);
    summary.push({ run, byKind });
    writeFileSync(join(values.out, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(`Run ${run} by kind:`);
    console.table(byKind);
  }
} finally {
  await server.close();
}
