import type { PdfJsLib } from "./pdf-text";

// The load of pdf.js in the browser (slice 5 Task 18b). The module and its worker script load only when a person drops
// a PDF, so they are in their own chunks. Vite emits the worker script as an asset of the app, under the base path of
// the app. So the page loads it from its own origin, never from a CDN.
// Sources, read on 2026-11-27:
// - https://vite.dev/guide/assets.html#explicit-url-imports: "Assets that are not included in the internal list or in
//   assetsInclude can be explicitly imported as a URL using the ?url suffix."
// - pdfjs-dist 6.5.438, types/src/display/worker_options.d.ts: "The workerSrc option should always be set, in order to
//   prevent any issues when using the PDF.js library."
// - https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions: the API and the worker must have the exact same
//   version. A worker from a CDN is a named cause of a mismatch. Both come from the one pinned package here.

let loaded: Promise<PdfJsLib> | null = null;

export function loadPdfJs(): Promise<PdfJsLib> {
  loaded ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib as unknown as PdfJsLib;
  });
  // A failed load can try again on the next drop.
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
}
