// Score a saved run of E4 against the answer key, with no model call. Run it with Node 22 from ss-assist-app/:
// pnpm eval:e4:score <folder> [--json]
//
// The folder holds the e4.jsonl of a run. The script writes no file. --json gives the whole score as JSON.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean", default: false } } });
if (positionals.length !== 1) throw new Error("Give the folder of one saved run.");
const text = readFileSync(join(resolve(positionals[0]), "e4.jsonl"), "utf8");

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { scoreSavedRun, savedScoreText } = await server.ssrLoadModule("/eval/e4/saved.ts");
  const score = await scoreSavedRun(text);
  console.log(values.json ? JSON.stringify(score, null, 2) : savedScoreText(score));
} finally {
  await server.close();
}
