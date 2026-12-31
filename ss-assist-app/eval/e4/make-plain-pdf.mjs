// Write the PDF of specification-plain.txt and its transcript again. Run it with Node 22 from ss-assist-app/ after a change of
// the text: node eval/e4/make-plain-pdf.mjs
// For another text, give its path: node eval/e4/make-plain-pdf.mjs eval/e4/second/specification.txt
// The two files go beside the text, with the names <text>.pdf and <text>-pdf.txt.
//
// The transcript is the text that the PDF reader of the product gives. plain-spec.test.ts checks that the two files are current.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const text = resolve(process.argv[2] ?? join(here, "specification-plain.txt"));
const start = text.replace(/\.txt$/, "");
if (start === text) throw new Error("Give the path of a .txt file.");
const server = await createServer({
  root: resolve(here, "../.."),
  configFile: false, logLevel: "error", appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { prosePdf } = await server.ssrLoadModule("/eval/e4/plain-pdf.ts");
  const { readPdf } = await server.ssrLoadModule("/src/jobs/submission/pdf-text.ts");
  const bytes = prosePdf(readFileSync(text, "utf8"));
  const read = await readPdf(new Blob([bytes]), () => import("pdfjs-dist/legacy/build/pdf.mjs"));
  if (!read.ok || read.unread.length > 0) throw new Error("The PDF reader did not read each page.");
  writeFileSync(`${start}.pdf`, bytes);
  writeFileSync(`${start}-pdf.txt`, `${read.text}\n`);
  console.log(`Wrote ${read.pages} pages, ${read.text.length} characters.`);
} finally {
  await server.close();
}
