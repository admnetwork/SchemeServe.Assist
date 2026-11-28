import { layoutPdf, type PdfPageText, type PdfTextItem, type UnreadPage } from "../../domain/ingest/pdf-layout";
import { characterCount, CONVERT_MAX_BYTES, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { loadPdfJs } from "./pdf-js";

// The text of a PDF, read in the browser with pdf.js (slice 5 Task 18b, Nic 2026-11-27). The file never leaves the
// browser. The text and the list of pages not read go to React state only. Nothing is logged or stored.
//
// The pdf.js API, pdfjs-dist 6.5.438. Sources, read on 2026-11-27:
// - https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html: getTextContent(params) gives a
//   promise of a TextContent. getOperatorList(params) gives a promise of a PDFOperatorList. commonObjs is a PDFObjects.
// - The type definitions of the package (types/src/display/api.d.ts) agree, and give the fields of a TextItem: str,
//   transform (the x and y of the origin are entries 4 and 5), width, height, and fontName. fontName is the name that
//   pdf.js gives to the loaded font, such as "g_d0_f1", not the PDF name.
// - The PDF name of the font is the "name" property of the font object in page.commonObjs. The worker sends it only with
//   fontExtraProperties true (api.d.ts: "Include additional properties, which are unused during rendering"), and only
//   for a font of the operator list. So the read gets the operator list of a page after its text, and only for a page
//   with text. Checked in the source of the package: EXPORT_DATA_EXTRA_PROPERTIES holds "name", and
//   TranslatedFont.send runs from handleSetFont of the operator list only. The ids of fontName are those of the fonts
//   that the operator list sends.
// - disableFontFace true: pdf.js does not add the fonts of the file to the document. The read needs no glyph shapes.
// - verbosity VerbosityLevel.ERRORS (0): pdf.js logs no warnings and no information. No log line holds a value.

// The part of the pdf.js module that the read uses. The tests give the legacy build, which runs in Node.
export type PdfJsLib = {
  getDocument: (params: { data: Uint8Array; fontExtraProperties: boolean; disableFontFace: boolean; verbosity: number }) => {
    promise: Promise<PdfDocument>;
    destroy: () => Promise<void>;
  };
};

type PdfDocument = { numPages: number; getPage: (number: number) => Promise<PdfPage> };

export type PdfPage = {
  getOperatorList: () => Promise<unknown>;
  getTextContent: () => Promise<{ items: unknown[] }>;
  commonObjs: { has: (id: string) => boolean; get: (id: string) => unknown };
  cleanup: () => unknown;
};

// The reason of a refusal, as convertFile gives it. reader-unavailable: the pdf.js chunk or its worker did not load.
export type PdfRefusal = "too-large" | "not-convertible" | "too-long" | "reader-unavailable";

// A refusal of a file with no page read keeps the list of pages not read, for the vision fallback (Task 18c).
export type PdfTextResult = { ok: true; text: string; unread: UnreadPage[] } | { ok: false; reason: PdfRefusal; unread?: UnreadPage[] };

// VerbosityLevel.ERRORS of pdf.js (shared/util.js). A literal, so that this module does not load pdf.js.
const ERRORS_ONLY = 0;

// The PDF name of a font, or "" when pdf.js gives no name.
function fontName(page: PdfPage, id: string): string {
  if (!page.commonObjs.has(id)) return "";
  const font: unknown = page.commonObjs.get(id);
  if (typeof font !== "object" || font === null || !("name" in font)) return "";
  return typeof font.name === "string" ? font.name : "";
}

type RawTextItem = { str: string; transform: unknown[]; width: number; height: number; fontName: string };

// A TextItem of pdf.js. A marked content item has no str. includeMarkedContent is off, so none comes.
function isTextItem(item: unknown): item is RawTextItem {
  if (typeof item !== "object" || item === null) return false;
  const fields = item as Record<string, unknown>;
  return (
    typeof fields.str === "string" &&
    Array.isArray(fields.transform) &&
    typeof fields.width === "number" &&
    typeof fields.height === "number" &&
    typeof fields.fontName === "string"
  );
}

function numberAt(list: readonly unknown[], index: number): number {
  const value = list[index];
  return typeof value === "number" ? value : 0;
}

function textItemsOf(page: PdfPage, items: readonly RawTextItem[]): PdfTextItem[] {
  return items.map((item) => ({
    text: item.str,
    x: numberAt(item.transform, 4),
    y: numberAt(item.transform, 5),
    width: item.width,
    height: item.height,
    font: fontName(page, item.fontName),
    // The full matrix, so that the layout can find rotated or skewed text.
    transform: [0, 1, 2, 3, 4, 5].map((index) => numberAt(item.transform, index)),
  }));
}

// The text items of one page. The vision fallback (Task 18c) reads the option words of a page from them.
export async function readPageText(page: PdfPage, number: number): Promise<PdfPageText> {
  const content = await page.getTextContent();
  const items = content.items.filter(isTextItem);
  // The operator list sends the font names. A page with no text needs none.
  if (items.some((item) => item.str.trim() !== "")) await page.getOperatorList();
  return { page: number, items: textItemsOf(page, items) };
}

// The text items of each page of the file.
export async function readPdfPages(lib: PdfJsLib, bytes: Uint8Array): Promise<PdfPageText[]> {
  const task = lib.getDocument({ data: bytes, fontExtraProperties: true, disableFontFace: true, verbosity: ERRORS_ONLY });
  try {
    const document = await task.promise;
    const pages: PdfPageText[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      pages.push(await readPageText(page, number));
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

// The text of a PDF file. A file over the body limit is refused before it is read. A reader that does not load gives
// its own reason. A file that pdf.js cannot open, or with no page read, is not convertible. The refusal of a file with
// no page read keeps the list of pages not read. A text over the character limit is refused, never cut.
export async function readPdf(file: Blob, load: () => Promise<PdfJsLib> = loadPdfJs): Promise<PdfTextResult> {
  if (file.size > CONVERT_MAX_BYTES) return { ok: false, reason: "too-large" };
  let lib: PdfJsLib;
  try {
    lib = await load();
  } catch {
    return { ok: false, reason: "reader-unavailable" };
  }
  let pages: PdfPageText[];
  try {
    pages = await readPdfPages(lib, new Uint8Array(await file.arrayBuffer()));
  } catch {
    // The message of pdf.js is not shown and not logged.
    return { ok: false, reason: "not-convertible" };
  }
  const { text, unread } = layoutPdf(pages);
  if (pages.length === 0) return { ok: false, reason: "not-convertible" };
  if (unread.length === pages.length) return { ok: false, reason: "not-convertible", unread };
  if (characterCount(text) > SUBMISSION_MAX_CHARACTERS) return { ok: false, reason: "too-long" };
  return { ok: true, text, unread };
}
