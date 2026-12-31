import { loadPdfJs } from "./submission/pdf-js";

// The pages of a PDF for the file viewer (slice 19 Task 26). The browser draws one page at a time on a canvas with pdf.js. The
// viewer of the experiment was the PDF viewer of the browser in a frame. The policy of the page allows no such frame, and that
// viewer can run a script of the file and follow its links. pdf.js runs neither here, and it gets the bytes, so it makes no
// request for the file.

type Viewport = { width: number; height: number };
type Page = {
  getViewport(params: { scale: number }): Viewport;
  render(params: { canvas: HTMLCanvasElement; viewport: Viewport }): { promise: Promise<void> };
  cleanup(): void;
};
type Lib = {
  getDocument(params: { data: Uint8Array; isEvalSupported: boolean; disableFontFace: boolean; enableXfa: boolean; verbosity: number }): {
    promise: Promise<{ numPages: number; getPage(number: number): Promise<Page> }>;
    destroy(): Promise<void>;
  };
};

// The long side of a page in pixels, so that small text is clear on a screen with a high density.
const LONG_SIDE = 1800;
const ERRORS_ONLY = 0;

export type PdfPages = {
  count: number;
  // False when the browser cannot draw the page. Give each page its own canvas.
  draw(page: number, canvas: HTMLCanvasElement): Promise<boolean>;
  close(): void;
};

// disableFontFace: pdf.js draws each glyph as a path, and adds no font of the file to the page (page-render.ts).
// Null when pdf.js does not load, or cannot open the file, such as a file with a password. The message of pdf.js can hold content
// of the file, so it is not shown and not logged.
export async function openPdfPages(bytes: Uint8Array, load: () => Promise<unknown> = loadPdfJs): Promise<PdfPages | null> {
  let task: ReturnType<Lib["getDocument"]> | undefined;
  try {
    const lib = (await load()) as Lib;
    // pdf.js takes the buffer away from the page, so it gets a copy.
    task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, enableXfa: false, verbosity: ERRORS_ONLY });
    const file = await task.promise;
    const { destroy } = task;
    const close = destroy.bind(task);
    return {
      count: file.numPages,
      async draw(number, canvas) {
        try {
          const page = await file.getPage(number);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(base.width, base.height) });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          page.cleanup();
          return true;
        } catch {
          return false;
        }
      },
      close: () => void close().catch(() => undefined),
    };
  } catch {
    void task?.destroy().catch(() => undefined);
    return null;
  }
}
