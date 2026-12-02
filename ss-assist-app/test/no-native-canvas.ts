import { createRequire } from "node:module";

// The legacy build of pdf.js loads the optional package @napi-rs/canvas when it runs in Node. The tests never render a
// page with it: they read text, and page-render.test.ts gives a fake draw. On Nic's machine, the load of its native Skia
// module took 9 to 19 s, most of it system CPU (measured 2026-12-02). That made the first pdf.js test of a file time out.
// This setup file puts an empty module in the require cache in place of the package, so pdf.js does not load it.
// pdf.js then warns that it cannot set DOMMatrix and Path2D. Only the render of a page uses them.
// Source: pdfjs-dist 6.5.438, legacy/build/pdf.mjs. In Node it calls require("@napi-rs/canvas") from
// createRequire(import.meta.url) in a try block, and uses the result only to set DOMMatrix and Path2D on globalThis.
// NodeCanvasFactory loads the package again for a canvas. No test makes one.
const fromPdfJs = createRequire(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const canvasPath = fromPdfJs.resolve("@napi-rs/canvas");
fromPdfJs.cache[canvasPath] ??= { id: canvasPath, filename: canvasPath, loaded: true, exports: {} } as unknown as NodeJS.Module;
