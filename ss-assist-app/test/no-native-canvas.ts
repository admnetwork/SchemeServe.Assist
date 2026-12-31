import { createRequire } from "node:module";

// The legacy build of pdf.js loads the optional package @napi-rs/canvas when it runs in Node. The tests never render a
// page with it: they read text, and page-render.test.ts gives a fake draw. On Nic's machine, the load of its native Skia
// module took 9 to 19 s, most of it system CPU (measured 2026-12-02). That made the first pdf.js test of a file time out.
// This setup file puts an empty module in the require cache in place of the package, so pdf.js does not load it.
// pdf.js then warns that it cannot set DOMMatrix and Path2D.
// Source: pdfjs-dist 6.5.438, legacy/build/pdf.mjs. In Node it calls require("@napi-rs/canvas") from
// createRequire(import.meta.url) in a try block, and uses the result only to set DOMMatrix and Path2D on globalThis.
// Limits of the stub:
// - NodeCanvasFactory loads the package again for a canvas. A canvas request through it now throws. No test makes one.
// - getOperatorList compiles a Type3 glyph that is drawn as an image mask with DOMMatrix (compileType3Glyph,
//   legacy/build/pdf.worker.mjs:22050). Without DOMMatrix, pdf.js may skip that part with no error under the default
//   ignoreErrors. So a future fixture with such a font can give a different result in a test than in the browser.
// src/jobs/submission/no-native-canvas.test.ts checks that pdf.js loads no file of the real package.

// The path of the package as pdfjs-dist resolves it. Undefined when the optional package is not installed: then pdf.js
// cannot load it, and there is nothing to stub.
export const canvasPath: string | undefined = stubCanvas();

function stubCanvas(): string | undefined {
  const fromPdfJs = createRequire(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  let path: string;
  try {
    path = fromPdfJs.resolve("@napi-rs/canvas");
  } catch {
    return undefined;
  }
  fromPdfJs.cache[path] ??= { id: path, filename: path, loaded: true, exports: {} } as unknown as NodeJS.Module;
  return path;
}
