import { FORM_FIELD_FONT, layoutPdf, type PdfPageText, type PdfTextItem, type UnreadPage } from "../../domain/ingest/pdf-layout";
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
//
// The form fields (Task 18d), pdfjs-dist 6.5.438, read on 2026-11-30 in the installed package:
// - types/src/display/api.d.ts: PDFPageProxy.getAnnotations({ intent }) gives a promise of an array of annotation data.
//   The intent "display" (the default) gives the viewable annotations. PDFPageProxy.rotate is the rotation of the page
//   in degrees clockwise. PDFPageProxy.view is the visible part of the page in user space [x1, y1, x2, y2].
// - legacy/build/pdf.worker.mjs, class Annotation: data.subtype ("Widget"), data.rect (user space, normalized
//   [x1, y1, x2, y2]), data.rotation (from /MK /R, 0, 90, 180, or 270). getAnnotationsData keeps an annotation for
//   "display" only when it is viewable, so a field with the Hidden or NoView flag does not come. class WidgetAnnotation:
//   data.fieldType ("Tx", "Btn", "Ch", "Sig", or null), data.fieldValue, data.hidden, data.password.
// - class TextWidgetAnnotation: fieldValue is a string ("" when not set), data.multiLine. WidgetAnnotation:
//   data.defaultAppearanceData.fontSize is the font size of /DA, 0 for an automatic size.
// - WidgetAnnotation._getAppearance and _getMultilineAppearance draw the value of a text field. LINE_FACTOR is 1.35 and
//   LINE_DESCENT_FACTOR is 0.35. A single line is centred: its baseline is (height - 1.35 size) / 2 + 0.35 size above
//   the bottom. Multiple lines start at the top: the first baseline is the padding (at most 1) and 1 size below the top,
//   and each next line 1.35 sizes lower. An automatic size is at most (height - 2) / 1.35 for one line, and 12 is the
//   size of the line height of multiple lines (_computeFontSize).
// - class ButtonWidgetAnnotation: data.checkBox, data.radioButton, data.pushButton. A check box has data.exportValue,
//   and its fieldValue is "Off" or the export value. A radio button has data.buttonValue, and its fieldValue is the
//   value of the group (/V of the parent).
// - class ChoiceWidgetAnnotation: fieldValue is an array of export values. data.options holds { exportValue,
//   displayValue } for each option.
// - class SignatureWidgetAnnotation: fieldValue is null.
// The page text of pdf.js (getTextContent) does not hold the field values.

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
  getAnnotations: (params: { intent: "display" }) => Promise<unknown[]>;
  view: readonly number[];
  rotate: number;
  commonObjs: { has: (id: string) => boolean; get: (id: string) => unknown };
  cleanup: () => unknown;
};

// The reason of a refusal, as convertFile gives it. reader-unavailable: the pdf.js chunk or its worker did not load.
export type PdfRefusal = "too-large" | "not-convertible" | "too-long" | "reader-unavailable";

// A refusal of a file with no page read keeps the list of pages not read, for the vision fallback (Task 18c).
// formFieldValues is the count of the form field values of the pages read (Task 18d).
export type PdfTextResult = { ok: true; text: string; unread: UnreadPage[]; formFieldValues: number } | { ok: false; reason: PdfRefusal; unread?: UnreadPage[] };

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

// The glyphs of a ticked and an empty form field box. The glyph map knows them in any font (pdf-glyphs.ts).
const FIELD_TICKED = "\u2612";
const FIELD_EMPTY = "\u2610";
// The line height of a text field value, in font sizes (LINE_FACTOR of pdf.js), and the share of the descent.
const LINE_FACTOR = 1.35;
const DESCENT_FACTOR = 0.35;
// The font size of the lines of a multi-line value with an automatic size (pdf.js _computeFontSize).
const AUTO_MULTILINE_SIZE = 12;
// A rectangle may pass the edge of the page by this much, in PDF units, for a rounding error.
const PAGE_EDGE = 0.5;
// The line breaks of a multi-line value.
const LINE_BREAK = /\r\n|[\r\n\u0085\u2028\u2029]/u;

type Rect = { x1: number; y1: number; x2: number; y2: number };

// What a widget shows. text: the lines of a text or choice value, whether pdf.js draws them from the top (a multi-line
// field), and the font size of /DA (0 for an automatic size). box: a check box or a radio button. null: nothing, such
// as an empty field, a push button, or a signature field.
type FieldShows = { kind: "text"; lines: string[]; multiLine: boolean; size: number } | { kind: "box"; ticked: boolean } | null;

// The font size of /DA, or 0 when it is automatic or not a size.
function fontSizeOf(field: Record<string, unknown>): number {
  const data = field.defaultAppearanceData;
  const size = isRecord(data) ? data.fontSize : undefined;
  return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The display value of a choice: the display value of the option whose export value it is, else the value itself.
function choiceText(field: Record<string, unknown>, value: string): string {
  const options = Array.isArray(field.options) ? field.options.filter(isRecord) : [];
  const option = options.find((entry) => entry.exportValue === value);
  return option !== undefined && typeof option.displayValue === "string" ? option.displayValue : value;
}

function fieldShows(field: Record<string, unknown>): FieldShows {
  if (field.subtype !== "Widget" || field.hidden === true) return null;
  const value = field.fieldValue;
  if (field.fieldType === "Tx") {
    if (field.password === true || typeof value !== "string" || value.trim() === "") return null;
    return { kind: "text", lines: value.split(LINE_BREAK), multiLine: field.multiLine === true, size: fontSizeOf(field) };
  }
  if (field.fieldType === "Ch") {
    const values = (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
    return values.length === 0 ? null : { kind: "text", lines: [values.map((entry) => choiceText(field, entry)).join(", ")], multiLine: false, size: fontSizeOf(field) };
  }
  if (field.fieldType === "Btn" && field.pushButton !== true && (field.checkBox === true || field.radioButton === true)) {
    // The value of the on state: the export value of a check box, the button value of a radio button.
    const on = field.checkBox === true ? field.exportValue : field.buttonValue;
    return { kind: "box", ticked: typeof value === "string" && value !== "Off" && typeof on === "string" && value === on };
  }
  return null;
}

// The rectangle of a widget, or null when code cannot place it: not 4 finite numbers, zero size, a rotated widget or
// page, or a rectangle outside the visible part of the page.
function placedRect(field: Record<string, unknown>, page: PdfPage): Rect | null {
  const rect = field.rect;
  const view = page.view;
  const finite = (list: unknown): list is number[] => Array.isArray(list) && list.length === 4 && list.every((entry) => typeof entry === "number" && Number.isFinite(entry));
  if (!finite(rect) || !finite(view)) return null;
  if ((field.rotation ?? 0) !== 0 || page.rotate % 360 !== 0) return null;
  const [x1, y1, x2, y2] = [Math.min(rect[0]!, rect[2]!), Math.min(rect[1]!, rect[3]!), Math.max(rect[0]!, rect[2]!), Math.max(rect[1]!, rect[3]!)];
  if (x2 - x1 <= 0 || y2 - y1 <= 0) return null;
  const [left, bottom, right, top] = [Math.min(view[0]!, view[2]!), Math.min(view[1]!, view[3]!), Math.max(view[0]!, view[2]!), Math.max(view[1]!, view[3]!)];
  if (x1 < left - PAGE_EDGE || y1 < bottom - PAGE_EDGE || x2 > right + PAGE_EDGE || y2 > top + PAGE_EDGE) return null;
  return { x1, y1, x2, y2 };
}

// The items of what a widget shows, at its rectangle, where pdf.js draws them. x is the left edge, and the width is the
// width of the rectangle. A box: the rectangle, with the glyph of its state. A single line of text: centred, with the
// font size as its height. Multiple lines: one item for each line break, from the top, one line under the other. Null
// when the lines of a multi-line value do not fit in the rectangle: code cannot place them.
function fieldItems(shows: NonNullable<FieldShows>, rect: Rect): PdfTextItem[] | null {
  const width = rect.x2 - rect.x1;
  const height = rect.y2 - rect.y1;
  if (shows.kind === "box") {
    return [{ text: shows.ticked ? FIELD_TICKED : FIELD_EMPTY, x: rect.x1, y: rect.y1, width, height, font: FORM_FIELD_FONT }];
  }
  const item = (text: string, y: number, size: number): PdfTextItem => ({ text, x: rect.x1, y, width, height: size, font: FORM_FIELD_FONT });
  if (!shows.multiLine && shows.lines.length === 1) {
    const size = shows.size > 0 ? shows.size : (height - 2) / LINE_FACTOR;
    if (size <= 0) return null;
    return [item(shows.lines[0]!, rect.y1 + (height - LINE_FACTOR * size) / 2 + DESCENT_FACTOR * size, size)];
  }
  const size = shows.size > 0 ? shows.size : AUTO_MULTILINE_SIZE;
  const padding = Math.min(Math.floor((height - size) / 2), 1);
  const first = rect.y2 - padding - size;
  const baselines = shows.lines.map((_, index) => first - index * LINE_FACTOR * size);
  if (baselines[baselines.length - 1]! < rect.y1) return null;
  return shows.lines.flatMap((line, index) => (line.trim() === "" ? [] : [item(line, baselines[index]!, size)]));
}

// The form field values of a page (Task 18d). values counts each text value and each ticked box. A field value is
// untrusted text: it goes into the transcript as text only, through the character checks of the page text.
// unplaced is true when code cannot place a field value, or pdf.js cannot give the annotations: the page is then not
// read, and the vision model takes it. A field that shows nothing is never a reason.
async function formFieldsOf(page: PdfPage): Promise<{ items: PdfTextItem[]; values: number; unplaced: boolean }> {
  let annotations: unknown[];
  try {
    annotations = await page.getAnnotations({ intent: "display" });
  } catch {
    return { items: [], values: 0, unplaced: true };
  }
  const items: PdfTextItem[] = [];
  let values = 0;
  let unplaced = false;
  for (const field of Array.isArray(annotations) ? annotations.filter(isRecord) : []) {
    const shows = fieldShows(field);
    if (shows === null) continue;
    const rect = placedRect(field, page);
    if (rect === null) {
      unplaced = true;
      continue;
    }
    const placed = fieldItems(shows, rect);
    if (placed === null) {
      unplaced = true;
      continue;
    }
    items.push(...placed);
    if (shows.kind === "text" ? placed.length > 0 : shows.ticked) values += 1;
  }
  return { items, values, unplaced };
}

// The text items of one page, with the form field values. The vision fallback (Task 18c) reads the option words of a
// page from them.
export async function readPageText(page: PdfPage, number: number): Promise<PdfPageText> {
  const content = await page.getTextContent();
  const items = content.items.filter(isTextItem);
  // The operator list sends the font names. A page with no text needs none.
  if (items.some((item) => item.str.trim() !== "")) await page.getOperatorList();
  const fields = await formFieldsOf(page);
  return { page: number, items: [...textItemsOf(page, items), ...fields.items], formFields: { values: fields.values, unplaced: fields.unplaced } };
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
  const { text, unread, formFieldValues } = layoutPdf(pages);
  if (pages.length === 0) return { ok: false, reason: "not-convertible" };
  if (unread.length === pages.length) return { ok: false, reason: "not-convertible", unread };
  if (characterCount(text) > SUBMISSION_MAX_CHARACTERS) return { ok: false, reason: "too-long" };
  return { ok: true, text, unread, formFieldValues };
}
