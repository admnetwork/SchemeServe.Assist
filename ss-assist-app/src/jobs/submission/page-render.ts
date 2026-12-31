import type { OptionWord } from "../../domain/ingest/page-vision";
import { loadPdfJs } from "./pdf-js";
import { readPageText, type PdfPage } from "./pdf-text";
import { pageOptions } from "../../domain/ingest/page-vision";

// The images of the pages of a PDF that the transcript marks "not read" (slice 5 Task 18c, Nic's decisions of
// 2026-11-28). The browser renders each such page with pdf.js on a canvas, as a JPEG data URI, and reads the option
// words of its text layer. The image goes to the read-page task for one request only (page-vision-run.ts). Nothing here
// logs or stores the image, the words, or the file.
//
// The resolution: the long side of the page gets 1600 pixels, so an A4 page is 1600 by 1131 pixels, about 190 dots for
// each inch. Body text of 9 points is then about 24 pixels high, and a tick box of 10 points is about 26 pixels wide.
// Llama 4 cuts an image into tiles of 336 by 336 pixels, so 1600 pixels is about 5 tiles on the long side.
// JPEG at quality 0.9 keeps the edges of the text and the boxes, and a page of text is a few hundred KB. The act route
// refuses an image over PAGE_IMAGE_MAX_CHARS (6 MiB of data URI), and page-vision-run.ts checks it before it sends.
//
// The pdf.js API, pdfjs-dist 6.5.438. Sources, read on 2026-11-28:
// - types/src/display/api.d.ts: PDFPageProxy.getViewport({ scale }) gives a PageViewport with width and height.
//   PDFPageProxy.render(params) gives a RenderTask with a promise. RenderParameters has canvas, viewport, and
//   canvasContext "for backwards compatibility; it is recommended to use the canvas parameter instead".
// - isEvalSupported false: pdf.js does not compile code with eval. The CSP of the page allows no eval.
// - disableFontFace true: pdf.js draws each glyph as a path, and adds no font of the file to the document.

export const RENDER_LONG_SIDE = 1600;
export const JPEG_QUALITY = 0.9;

// The image of one page, the option words of its text layer with the state of each box, and whether they are complete:
// each box of the page has an option word and a known state (pageOptions).
export type RenderedPage = { image: string; options: OptionWord[]; complete: boolean };

export type PageImages = {
  // Null when the file has no such page, or the browser cannot make its image.
  read(page: number): Promise<RenderedPage | null>;
  close(): Promise<void>;
};

export type OpenPageImages = (file: Blob) => Promise<PageImages | null>;

type Viewport = { width: number; height: number };

export type RenderablePage = PdfPage & {
  getViewport(params: { scale: number }): Viewport;
  render(params: { canvas: HTMLCanvasElement; viewport: Viewport }): { promise: Promise<void> };
};

type RenderDocument = { numPages: number; getPage: (number: number) => Promise<RenderablePage> };

type RenderLib = {
  getDocument: (params: { data: Uint8Array; fontExtraProperties: boolean; disableFontFace: boolean; isEvalSupported: boolean; verbosity: number }) => {
    promise: Promise<RenderDocument>;
    destroy: () => Promise<void>;
  };
};

// Draws a page at a scale, and gives a JPEG data URI, or null.
export type DrawPage = (page: RenderablePage, scale: number) => Promise<string | null>;

// VerbosityLevel.ERRORS of pdf.js.
const ERRORS_ONLY = 0;

// The draw of the browser: a canvas that is not in the document. Null when the browser gives no 2D context.
export const drawOnCanvas: DrawPage = async (page, scale) => {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    if (canvas.getContext("2d") === null) return null;
    await page.render({ canvas, viewport }).promise;
    const image = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    return image.startsWith("data:image/jpeg;base64,") ? image : null;
  } catch {
    return null;
  } finally {
    // Free the memory of the canvas.
    canvas.width = 0;
    canvas.height = 0;
  }
};

// Opens the file once for the images of its pages. Null when pdf.js does not load or cannot open the file. The message
// of pdf.js is not shown and not logged.
export async function openPageImages(file: Blob, load: () => Promise<unknown> = loadPdfJs, draw: DrawPage = drawOnCanvas): Promise<PageImages | null> {
  let lib: RenderLib;
  let task: ReturnType<RenderLib["getDocument"]>;
  let document: RenderDocument;
  try {
    lib = (await load()) as RenderLib;
    task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), fontExtraProperties: true, disableFontFace: true, isEvalSupported: false, verbosity: ERRORS_ONLY });
  } catch {
    return null;
  }
  try {
    document = await task.promise;
  } catch {
    await task.destroy().catch(() => undefined);
    return null;
  }
  return {
    async read(number) {
      if (!Number.isInteger(number) || number < 1 || number > document.numPages) return null;
      try {
        const page = await document.getPage(number);
        const text = await readPageText(page, number);
        const base = page.getViewport({ scale: 1 });
        const image = await draw(page, RENDER_LONG_SIDE / Math.max(base.width, base.height));
        page.cleanup();
        return image === null ? null : { image, ...pageOptions(text) };
      } catch {
        return null;
      }
    },
    async close() {
      await task.destroy().catch(() => undefined);
    },
  };
}
