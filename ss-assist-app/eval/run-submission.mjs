// The presentation of made-up answer sets on the real model (slice 13 Task 38). Run it with Node 22 from ss-assist-app/:
// pnpm eval:submission [options]. Start the eval Worker first: pnpm eval:worker. Do not run it beside another evaluation.
//
//   --runs <n>        Documents of each set and style. Default 1.
//   --styles <list>   tidy, untidy, or the two with a comma between them. Default tidy,untidy.
//   --only <names>    Set names with commas between them: shop, property, long. Only long has a page of more than 20 answers.
//   --section-items <n>  The most answers of one section, or none for each answer of the page. The default is the size of the
//                     product. The runs before 2026-12-24 and 2026-12-25-sections-20 have 20.
//   --effort <effort> max, high, or low in place of the effort of the product. The effort of a result is null without it.
//   --base <url>      The eval Worker on localhost. Default http://localhost:8790.
//   --out <folder>    Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//
// measures of each result gives the tokens, the cost, and the time that a person waits (eval/measures.ts).
// The folder gets results.jsonl (one line for each document), and the Markdown and the DOCX of each document. One document at a
// time, with at most 4 calls at one time.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { runs: { type: "string", default: "1" }, styles: { type: "string", default: "tidy,untidy" }, only: { type: "string" }, "section-items": { type: "string" }, effort: { type: "string" }, base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
const styles = values.styles.split(",");
if (!values.out || !/^[1-9]\d?$/.test(values.runs) || !styles.every((style) => ["tidy", "untidy"].includes(style)) || !/^http:\/\/localhost:\d+$/.test(values.base)) throw new Error("Give --out, runs of 1 to 99, styles of tidy or untidy, and a base on localhost.");
if (values.effort !== undefined && !["max", "high", "low"].includes(values.effort)) throw new Error("The effort is max, high, or low.");

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { refuseOtherRuns } = await server.ssrLoadModule("/eval/active-runs.ts");
  refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
  const { costText, readSectionItems, runDocument, sendTo, SET_NAMES } = await server.ssrLoadModule("/eval/submission/run.ts");
  const names = values.only?.split(",") ?? SET_NAMES;
  if (!names.every((name) => SET_NAMES.includes(name))) throw new Error(`The sets are: ${SET_NAMES.join(", ")}.`);
  const maxItems = readSectionItems(values["section-items"]);
  mkdirSync(values.out, { recursive: true });
  for (let run = 1; run <= Number(values.runs); run += 1) {
    for (const name of names) {
      for (const style of styles) {
        const { result, files } = await runDocument(name, style, run, sendTo(values.base, values.effort), maxItems);
        appendFileSync(join(values.out, "results.jsonl"), `${JSON.stringify({ ...result, effort: values.effort ?? null })}\n`);
        for (const file of files) writeFileSync(join(values.out, file.name), file.bytes);
        const failed = result.sections.flatMap((section) => section.failed);
        const extras = result.sections.flatMap((section) => section.extras);
        console.log(`${name} ${style} ${run}: ${result.passed ? "passed" : "FAILED"}, ${result.answers} answers, ${failed.length} failed, ${extras.length} extra texts, ${result.calls.length} calls, slowest ${Math.max(0, ...result.calls.map((call) => call.seconds))} s, ${costText(result.measures)}`);
        for (const { id, label, state } of failed) console.log(`  ${id} ${state}: ${label}`);
        for (const { text } of extras) console.log(`  extra: ${text}`);
      }
    }
  }
} finally {
  await server.close();
}
