// The round trip of the build version on the real model (slice 13 Task 35). Run it with Node 22 from ss-assist-app/:
// pnpm eval:round-trip --out <folder> [options]. Start the eval Worker first: pnpm eval:worker. Do not run it beside another
// evaluation.
//
//   --out <folder>  Required. Use a folder in inputs/eval-runs/ of the repo. Git ignores it. The same folder resumes a run.
//   --base <url>    The eval Worker on localhost. Default http://localhost:8790.
//
// The folder gets specification.md (the input of the build), round-trip.jsonl (one line for each call), round-trip-summary.json, and
// round-trip.md, which a person reads.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { base: { type: "string", default: "http://localhost:8790" }, out: { type: "string" } } });
if (!values.out || !/^http:\/\/localhost:\d+$/.test(values.base)) throw new Error("Give --out, and a base on localhost.");

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { readable, runRoundTrip } = await server.ssrLoadModule("/eval/round-trip/run.ts");
  mkdirSync(values.out, { recursive: true });
  const report = await runRoundTrip(values.base, resolve(values.out), {
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    progress: (text) => console.log(text),
    read: (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    append: (path, text) => appendFileSync(path, text),
    write: (path, text) => writeFileSync(path, text),
    processes: () => execFileSync("ps", ["-ww", "-eo", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
    ownPid: process.pid,
  });
  console.log(readable(report));
} finally {
  await server.close();
}
