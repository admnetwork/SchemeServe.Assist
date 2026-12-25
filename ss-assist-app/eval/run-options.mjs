// The match of values with made-up long lists on the real model (slice 13 Task 49). Run it with Node 22 from ss-assist-app/:
// pnpm eval:options --out <folder> [options]. Start the eval Worker first: pnpm eval:worker. Do not run it beside another
// evaluation.
//
//   --out <folder>      Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//   --runs <n>          Runs of each list. Default 3, because the worst of three runs counts (docs/model-quality.md).
//   --only <names>      List names with commas between them: trades, construction.
//   --room-tokens <n>   The room for the list in one call, from 1000. A small room puts the list in parts. The default is the
//                       window of the product.
//   --base <url>        The eval Worker on localhost. Default http://localhost:8790.
//
// The folder gets results.jsonl (one line for each list and run) and summary.json (the counts of each run).
// measures of each line gives the tokens, the cost, and the time that a person waits (eval/measures.ts).

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { runs: { type: "string", default: "3" }, only: { type: "string" }, "room-tokens": { type: "string" }, base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
if (!values.out || !/^[1-9]\d?$/.test(values.runs) || !/^http:\/\/localhost:\d+$/.test(values.base)) throw new Error("Give --out, runs of 1 to 99, and a base on localhost.");

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { refuseOtherRuns } = await server.ssrLoadModule("/eval/active-runs.ts");
  refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
  const { costText, readRoomTokens, runList, sendTo, totalOf, LIST_NAMES } = await server.ssrLoadModule("/eval/options/run.ts");
  const names = values.only?.split(",") ?? LIST_NAMES;
  if (!names.every((name) => LIST_NAMES.includes(name))) throw new Error(`The lists are: ${LIST_NAMES.join(", ")}.`);
  const windowTokens = readRoomTokens(values["room-tokens"]);
  mkdirSync(values.out, { recursive: true });
  const summary = [];
  for (let run = 1; run <= Number(values.runs); run += 1) {
    const scores = [];
    for (const name of names) {
      const result = await runList(name, run, sendTo(values.base), windowTokens);
      scores.push(result.score);
      appendFileSync(join(values.out, "results.jsonl"), `${JSON.stringify(result)}\n`);
      const { score, calls, parts, missedParts, measures, options } = result;
      console.log(`${name} ${run}: ${score.right} right, ${score.wrong} wrong, ${score.missed} missed, ${score.rightNone} right with no option, ${score.refused} not in the list, ${score.failed} failed, ${options} options in ${parts} parts (${missedParts} with no answer), ${calls.length} calls, ${costText(measures)}`);
      for (const { value, right, given, reason } of result.faults) console.log(`  ${value}: gave ${given ?? "no option"}, right is ${right.join(" or ") || "no option"}. ${reason}`);
    }
    const total = totalOf(scores);
    summary.push({ run, ...total });
    writeFileSync(join(values.out, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(`Run ${run}:`);
    console.table(total);
  }
} finally {
  await server.close();
}
