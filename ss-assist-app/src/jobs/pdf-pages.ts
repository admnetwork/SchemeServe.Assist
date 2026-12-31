import { symbolBox, type TickState } from "../domain/ingest/pdf-glyphs";
import { loadPdfJs } from "./submission/pdf-js";
import { TEXT_OPS } from "./submission/pdf-text";

// The pages of a PDF for the file viewer (slice 19 Task 26). The browser draws one page at a time on a canvas with pdf.js. The
// viewer of the experiment was the PDF viewer of the browser in a frame. The policy of the page allows no such frame, and that
// viewer can run a script of the file and follow its links. pdf.js runs neither here, and it gets the bytes, so it makes no
// request for the file.

type Viewport = { width: number; height: number };
type Font = { name?: string; missingFile: boolean; remeasure: boolean; getPathGenerator(objs: unknown, character: string): unknown };
type Glyph = { fontChar: string; unicode: string; isInFont: boolean; isSpace: boolean };
type Page = {
  getOperatorList(): Promise<{ fnArray: readonly number[]; argsArray: readonly (readonly unknown[] | null)[] }>;
  commonObjs: { has(id: string): boolean; get(id: string): unknown };
  getViewport(params: { scale: number }): Viewport;
  render(params: { canvas: HTMLCanvasElement; viewport: Viewport }): { promise: Promise<void> };
  cleanup(): void;
};
type Lib = {
  getDocument(params: { data: Uint8Array; isEvalSupported: boolean; disableFontFace: boolean; fontExtraProperties: boolean; enableXfa: boolean; verbosity: number }): {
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

// The boxes as paths, in parts of the font size, from the start of the glyph on its baseline. The inner square turns the other
// way, so it stays clear.
const FRAME = "M.08 -.04V.72H.84V-.04ZM.14 .02H.78V.66H.14Z";
export const BOX_PATHS: Readonly<Record<TickState, string>> = { empty: FRAME, ticked: `${FRAME}M.22 .33L.29 .4L.41 .28L.64 .56L.71 .5L.42 .14Z` };

// The fonts that have their boxes, with the path of each character.
const given = new WeakMap<Font, Map<string, unknown>>();

// A symbol font that the file does not hold: pdf.js draws its glyphs with a usual font, so a ticked box shows as T and an empty
// box as o (slice 19 Task 26). A person can then misread a declaration. So the font gets a path for each box that the glyph map
// knows, as if the file held it. pdf.js then draws the path in place of the letter, with the position, the turn, and the order of
// the glyph. The other glyphs stay as they are. This uses the internals of pdf.js 6.5.438 (CanvasGraphics.showText and paintChar),
// and the tests draw with that build.
async function giveBoxes(page: Page): Promise<void> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const fonts = new Map<string, Glyph[]>();
  let glyphs: Glyph[] = [];
  fnArray.forEach((op, index) => {
    const [first] = argsArray[index] ?? [];
    if (op === TEXT_OPS.setFont && typeof first === "string") {
      glyphs = fonts.get(first) ?? [];
      fonts.set(first, glyphs);
    } else if (op === TEXT_OPS.showText && Array.isArray(first)) {
      for (const glyph of first) if (typeof glyph === "object" && glyph !== null) glyphs.push(glyph as Glyph);
    }
  });
  for (const [id, shown] of fonts) {
    const font = page.commonObjs.has(id) ? (page.commonObjs.get(id) as Font) : undefined;
    if (!font?.name) continue;
    // A page before this one can have the same font, and its draw can still run.
    const boxes = given.get(font) ?? new Map<string, unknown>();
    if (!font.missingFile && !given.has(font)) continue;
    for (const { fontChar, unicode } of shown) {
      const state = symbolBox(font.name, unicode);
      if (state) boxes.set(fontChar, new Path2D(BOX_PATHS[state]));
    }
    if (boxes.size === 0) continue;
    // pdf.js leaves out a glyph that is not in a font of the file. The page must not lose one, so it does not show.
    if (shown.some(({ isInFont, isSpace }) => !isInFont && !isSpace)) throw new Error("A glyph is not in the font.");
    if (given.has(font)) continue;
    given.set(font, boxes);
    Object.defineProperties(font, {
      missingFile: { value: false, configurable: true },
      // The width of the letter must not move the box.
      remeasure: { value: false, configurable: true },
      getPathGenerator: { value: (_: unknown, character: string) => boxes.get(character), configurable: true },
    });
  }
}

// disableFontFace: pdf.js draws each glyph as a path, and adds no font of the file to the page (page-render.ts).
// Null when pdf.js does not load, or cannot open the file, such as a file with a password. The message of pdf.js can hold content
// of the file, so it is not shown and not logged.
export async function openPdfPages(bytes: Uint8Array, load: () => Promise<unknown> = loadPdfJs): Promise<PdfPages | null> {
  let task: ReturnType<Lib["getDocument"]> | undefined;
  try {
    const lib = (await load()) as Lib;
    // pdf.js takes the buffer away from the page, so it gets a copy.
    task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, fontExtraProperties: true, enableXfa: false, verbosity: ERRORS_ONLY });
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
          await giveBoxes(page);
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
