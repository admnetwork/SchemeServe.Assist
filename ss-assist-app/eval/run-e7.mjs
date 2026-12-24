// E7: the chat on the real model, with a made-up scheme. Run it with Node 22 from ss-assist-app/: pnpm eval:e7 [options].
// Start the eval Worker first: pnpm eval:worker. Do not run it beside another evaluation.
//
//   --runs <n>       Runs of each case. Default 3.
//   --mode <mode>    fast or deep. Default fast.
//   --only <ids>     Case ids with commas between them.
//   --base <url>     The eval Worker on localhost. Default http://localhost:8790.
//   --out <folder>   Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it.
//
// The folder gets results.jsonl (one line for each run, with the whole reply) and prompt.txt. Read the replies: the checks
// are signs only.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { runs: { type: "string", default: "3" }, mode: { type: "string", default: "fast" }, only: { type: "string" }, base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
if (!values.out || !["fast", "deep"].includes(values.mode) || !/^http:\/\/localhost:\d+$/.test(values.base)) throw new Error("Give --out, a mode of fast or deep, and a base on localhost.");
// Each run makes some model calls, and the model takes 20 requests in a minute.
const AT_ONCE = 4;

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { E7_CASES, promptText, runCase } = await server.ssrLoadModule("/eval/e7/run.ts");
  const only = values.only?.split(",");
  const jobs = E7_CASES.filter(({ id }) => !only || only.includes(id)).flatMap((item) => Array.from({ length: Number(values.runs) }, (_, n) => [item, n + 1]));
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, "prompt.txt"), promptText());
  const tally = new Map();
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const result = await runCase(job[0], values.mode, job[1], values.base);
      appendFileSync(join(values.out, "results.jsonl"), `${JSON.stringify(result)}\n`);
      for (const { name, ok } of result.checks) {
        const key = `${result.id}: ${name}`;
        const [pass, all] = tally.get(key) ?? [0, 0];
        tally.set(key, [pass + (ok ? 1 : 0), all + 1]);
      }
      console.log(`${result.id} ${job[1]}: ${result.seconds} s, ${result.modelCalls} calls${result.error ? `, ${result.error}` : ""}`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  console.log([...tally].sort().map(([key, [pass, all]]) => `${pass}/${all}  ${key}`).join("\n"));
} finally {
  await server.close();
}
