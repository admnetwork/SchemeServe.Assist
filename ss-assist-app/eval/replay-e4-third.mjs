// Compare the hand prices of the third specification with the rating of a saved run, with no model call. Run it with Node 22 from ss-assist-app/:
// node eval/replay-e4-third.mjs <folder of the run> [--spec <specification.txt>]
//
// The folder holds posts.json and replies/ of a run of spec-live. Such a run is in inputs/, so this is no test of the repo. The script writes no
// file. The hand prices are a draft that no underwriter approved (eval/e4/third/hand-prices.json).

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { spec: { type: "string" } } });
if (positionals.length !== 1) throw new Error("Give the folder of one saved run.");
const here = dirname(fileURLToPath(import.meta.url));
const folder = resolve(positionals[0]);
const spec = resolve(values.spec ?? join(here, "e4/third/specification.txt"));
if (!existsSync(spec)) throw new Error(`There is no specification at ${spec}. Give its path with --spec.`);

const replies = readdirSync(join(folder, "replies")).filter((name) => name.includes("build_ratings")).sort().map((name) => JSON.parse(readFileSync(join(folder, "replies", name), "utf8")));
const server = await createServer({
  root: resolve(here, ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { replayText } = await server.ssrLoadModule("/eval/e4/third/replay-cases.ts");
  console.log(replayText({ spec: readFileSync(spec, "utf8"), posts: JSON.parse(readFileSync(join(folder, "posts.json"), "utf8")), replies, key: JSON.parse(readFileSync(join(here, "e4/third/hand-prices.json"), "utf8")) }));
} finally {
  await server.close();
}
