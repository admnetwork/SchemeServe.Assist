// The summary of made-up schemes on the real model (slice 13 Task 33). Run it with Node 22 from ss-assist-app/:
// pnpm eval:summary --out <folder> [options]. Start the eval Worker first: pnpm eval:worker. Do not run it beside another
// evaluation.
//
//   --out <folder>    Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//   --runs <n>        Runs of each scheme. Default 1.
//   --only <names>    Scheme names with commas between them: normal, large. The large one has 2,000 rules and many calls.
//   --unit-chars <n>  The characters of one unit, from 1000. The default is the size of the product.
//   --effort <effort> max, high, or low in place of the effort of the product. The effort of a result is null without it.
//   --base <url>      The eval Worker on localhost. Default http://localhost:8790.
//
// The folder gets results.jsonl (one line for each scheme and run) and <name>-<run>.md, with the sentences, the texts of their
// items, the groups of the rules, and the refused sentences with the reason. A person reads these files, because no key says if a sentence is true.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { runs: { type: "string", default: "1" }, only: { type: "string" }, "unit-chars": { type: "string" }, effort: { type: "string" }, base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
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
  const { costText, readable, readUnitChars, runScheme, sendTo, SCHEME_NAMES } = await server.ssrLoadModule("/eval/summary/run.ts");
  const names = values.only?.split(",") ?? SCHEME_NAMES;
  if (!names.every((name) => SCHEME_NAMES.includes(name))) throw new Error(`The schemes are: ${SCHEME_NAMES.join(", ")}.`);
  const unitChars = readUnitChars(values["unit-chars"]);
  mkdirSync(values.out, { recursive: true });
  for (let run = 1; run <= Number(values.runs); run += 1) {
    for (const name of names) {
      const result = await runScheme(name, run, sendTo(values.base, values.effort), unitChars);
      appendFileSync(join(values.out, "results.jsonl"), `${JSON.stringify({ ...result, effort: values.effort ?? null })}\n`);
      writeFileSync(join(values.out, `${name}-${run}.md`), readable(result));
      const { calls, coverage, deciding, decisionWords, empty, failures, followed, groups, items, measures, other, otherShare, refused, refusedByReason, shown, units, warned, warnedShare } = result;
      console.log(`${name} ${run}: ${items} items, ${units} units, ${shown.length} sentences, ${refused.length} refused, ${failures.length} units failed, ${empty.length} units with no sentence, ${calls.length} calls, slowest ${Math.max(0, ...calls.map((call) => call.seconds))} s, ${costText(measures)}`);
      console.log(`  ${deciding} rules refer or decline, in ${groups.length} groups. ${(otherShare * 100).toFixed(1)}% are in "Other rules". ${other["left-out"]} left out by the model. ${warned} sentences have a warning (${(warnedShare * 100).toFixed(1)}%).`);
      console.table({ ...refusedByReason, ...Object.fromEntries(Object.entries(other).map(([reason, count]) => [`other rules: ${reason}`, count])), ...Object.fromEntries(Object.entries(decisionWords).map(([kind, count]) => [`decision word: ${kind}`, count])) });
      for (const text of coverage) console.log(`  ${text}`);
      for (const text of followed) console.log(`  look at: ${text}`);
    }
  }
} finally {
  await server.close();
}
