// Score a saved run of E4 against the answer key, with no model call. Run it with Node 22 from ss-assist-app/:
// pnpm eval:e4:score <folder> [--json] [--spec <name>]
//
// The folder holds the e4.jsonl of a run, and e4-suggest.jsonl when the run suggested questions. The script writes no file.
// --json gives the whole score as JSON. The name of the file gives the specification of the run: e4.jsonl, e4-plain.jsonl,
// e4-plain-pdf.jsonl, or e4-motor-trade-pdf.jsonl. --spec is necessary only when the folder has more than one of them.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean", default: false }, spec: { type: "string" } } });
if (positionals.length !== 1) throw new Error("Give the folder of one saved run.");
const pathOf = (name) => join(resolve(positionals[0]), name);

const server = await createServer({
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { scoreSavedRun, savedScoreText, specFile } = await server.ssrLoadModule("/eval/e4/saved.ts");
  const { spec, file, suggestFile } = specFile((name) => existsSync(pathOf(name)), values.spec);
  // A run from before the suggestions has no such file.
  const suggestText = existsSync(pathOf(suggestFile)) ? readFileSync(pathOf(suggestFile), "utf8") : undefined;
  const score = await scoreSavedRun(readFileSync(pathOf(file), "utf8"), suggestText, spec);
  console.log(values.json ? JSON.stringify(score, null, 2) : savedScoreText(score));
} finally {
  await server.close();
}
