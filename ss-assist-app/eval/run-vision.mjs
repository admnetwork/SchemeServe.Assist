// The vision runner (slice 5 Task 18c, review R2 of 2026-11-28). Run it with Node 22 from ss-assist-app/:
// pnpm eval:vision --pdf <file.pdf> --images <folder> [--base <url>] [--out <folder>]. Start the eval Worker first:
// pnpm eval:worker. See eval/e3/README.md, "Run the vision test".
//
// Options:
//   --pdf <file>       The PDF. The runner reads it with the browser layout code and finds the pages not read.
//   --images <folder>  The JPEG of each page, as pdftoppm makes them:
//                      pdftoppm -jpeg -jpegopt quality=90 -scale-to 1600 <file.pdf> <folder>/page
//   --base <url>       The eval Worker. Default http://localhost:8790. Only an http URL on localhost.
//   --out <folder>     The output folder. Default inputs/eval-runs/<YYYY-MM-DD>-vision/ in the repo root.
//
// The output folder gets vision.jsonl (one line for each page not read, appended as it arrives) and
// vision-summary.json. The lines hold the text that the model read. Git ignores inputs/. Never commit a results file.
//
// The core is eval/vision-runner.ts. This script loads it through the Vite dev server API, as eval/run-e1.mjs does.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageDir, "..");

function today() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function main() {
  const server = await createServer({
    root: packageDir,
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const runner = await server.ssrLoadModule("/eval/vision-runner.ts");
    const args = runner.parseVisionArgs(process.argv.slice(2));
    const pdf = resolve(process.cwd(), args.pdf);
    const images = resolve(process.cwd(), args.images);
    const outDir = args.outDir === undefined ? join(repoRoot, "inputs", "eval-runs", `${today()}-vision`) : resolve(process.cwd(), args.outDir);
    const { refuseOtherRuns } = await server.ssrLoadModule("/eval/active-runs.ts");
    refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
    mkdirSync(outDir, { recursive: true });
    const summary = await runner.runVision({ ...args, pdf, images }, outDir, {
      fetch: (url, init) => fetch(url, init),
      loadPdf: () => import("pdfjs-dist/legacy/build/pdf.mjs"),
      readBytes: (path) => (existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined),
      list: (dir) => (existsSync(dir) ? readdirSync(dir) : []),
      write: (path, text) => writeFileSync(path, text),
      append: (path, text) => appendFileSync(path, text),
      progress: (text) => console.log(text),
    });
    console.log(`Read ${summary.read}, unchecked ${summary.unchecked}, not read ${summary.notRead}, errors ${JSON.stringify(summary.errors)}. Output: ${outDir}`);
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  // The runner throws fixed text only.
  console.error(error instanceof Error ? error.message : "The run failed.");
  process.exitCode = 1;
});
