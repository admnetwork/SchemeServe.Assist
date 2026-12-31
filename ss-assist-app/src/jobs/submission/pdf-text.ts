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
// The form fields (Task 18d and its review), pdfjs-dist 6.5.438, read in the installed package. Lines are those of
// legacy/build/pdf.worker.mjs.
// - types/src/display/api.d.ts: PDFPageProxy.getAnnotations({ intent }) gives a promise of an array of annotation data.
//   The intent "display" (the default) gives the viewable annotations. PDFPageProxy.rotate is the rotation of the page
//   in degrees clockwise. PDFPageProxy.view is the visible part of the page in user space [x1, y1, x2, y2].
// - class Annotation (59568-59588): data.subtype ("Widget"), data.rect (user space, [x1, y1, x2, y2]), data.rotation
//   (/MK /R, setRotation 59745: 0, 90, 180, or 270). getAnnotationsData (65920) keeps an annotation for "display" only
//   when it is viewable, so a field with the Hidden or NoView flag does not come.
// - class WidgetAnnotation (60291-60365): data.fieldName, data.actions (collectActions 7108: a Map of the event names of
//   AnnotationActionEventType 5689, such as "Format" and "Keystroke", or null), data.fieldValue, data.fieldType ("Tx",
//   "Btn", "Ch", "Sig", or null), data.password, data.hidden. setDefaultAppearance (59683) and parseDefaultAppearance
//   (44331): data.defaultAppearanceData.fontName is the resource name of the /DA font, and fontSize is 0 for an
//   automatic size.
// - Annotation.extractTextContent (59900-59950): for a visible annotation with an appearance stream and no
//   NeedAppearances (TextWidgetAnnotation.hasTextContent 60970: `!!this.appearance && !this._needAppearances`),
//   getAnnotationsData (65937) reads the text of this.appearance into data.textContent (its lines) and
//   data.textPosition (the lowest x and y of its text items, from the bottom left of the rectangle).
//   TextWidgetAnnotation.extractTextContent (61082-61096) puts the lines of the value in its place when the two differ
//   only in white space. The same stream is what the page shows: with no stored value and no NeedAppearances,
//   _getAppearance gives null (60608-60612), and WidgetAnnotation.getOperatorList then draws this.appearance
//   (60440-60442). So the appearance text is the drawn text, also when a Format action made it.
// - class TextWidgetAnnotation (60884-60915): fieldValue is a string ("" when not set), data.textAlignment (/Q: 0 left,
//   1 centre, 2 right, or null), data.multiLine.
// - WidgetAnnotation._getAppearance (60598-60740) draws a value when the field has no appearance. It trims the end of
//   the value (60624). A field that is not multi-line removes the first line break only (60643). Assist removes each one.
//   The horizontal padding is 2. A single line is centred (60726): its baseline is (height - 1.35 size) / 2 + 0.35 size
//   above the bottom. Multiple lines (_getMultilineAppearance 61007) start at the top: the first baseline is the padding
//   (60714, at most 1) and 1 size below the top, and each next line 1.35 sizes lower. _computeFontSize (60761-60830):
//   for an automatic size, the height is the field height less 2. One line takes height / 1.35. Multiple lines take
//   height / n / 1.35, where n is the larger of round(height / (12 x 1.35)) and the count of lines (60766, 60798).
//   pdf.js makes the size smaller when the lines wrap. Assist does not.
// - class ButtonWidgetAnnotation (61120-61135): data.checkBox, data.radioButton, data.pushButton. A check box has
//   data.exportValue, and its fieldValue is "Off" or the export value. A radio button has data.buttonValue, and its
//   fieldValue is the value of the group (/V of the parent).
// - class ChoiceWidgetAnnotation (61586-61632): fieldValue is an array of export values. data.options holds
//   { exportValue, displayValue } for each option. data.combo is false for a list box.
// - class SignatureWidgetAnnotation: fieldValue is null.
// The page text of pdf.js (getTextContent) does not hold the field values.
//
// Invisible text (Task 18e), pdfjs-dist 6.5.438. getTextContent gives text in render mode 3 (invisible) like visible
// text: PartialEvaluator.getTextContent (41787) does not read the render mode. The operator list keeps it:
// setTextRenderingMode (41426) is an operator with the mode as its argument, setFont has the loaded name of the font as
// its first argument, the same name as fontName of a TextItem. The appearance of an annotation stands between
// beginAnnotation and endAnnotation, and its text is not in the page text. The OPS numbers are those of OPS (5721).
// Render modes 3 and 7 draw nothing (PDF 32000-1, 9.3.6, table 106).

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
// formFieldValues is the count of the form field values of the pages read (Task 18d). pages is the count of all pages.
export type PdfTextResult = { ok: true; text: string; pages: number; unread: UnreadPage[]; formFieldValues: number } | { ok: false; reason: PdfRefusal; unread?: UnreadPage[] };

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

// The numbers of the pdf.js operators that the render mode of the text depends on (OPS of pdf.js). Literals, so that
// this module does not load pdf.js. A test checks them against the legacy build.
export const TEXT_OPS = {
  save: 10,
  restore: 11,
  setFont: 37,
  setTextRenderingMode: 38,
  showText: 44,
  showSpacedText: 45,
  nextLineShowText: 46,
  nextLineSetSpacingShowText: 47,
  paintFormXObjectBegin: 74,
  paintFormXObjectEnd: 75,
  beginAnnotation: 80,
  endAnnotation: 81,
} as const;

const SHOW_TEXT: ReadonlySet<number> = new Set([TEXT_OPS.showText, TEXT_OPS.showSpacedText, TEXT_OPS.nextLineShowText, TEXT_OPS.nextLineSetSpacingShowText]);

// The loaded names of the fonts that the page content draws only in an invisible render mode (3 or 7), outside the
// appearances of the annotations. A font that the page draws also in a visible mode is not in the set. An operator list
// of another form gives an empty set, so that no item is left out.
function invisibleFonts(operatorList: unknown): Set<string> {
  const modes = new Map<string, Set<number>>();
  if (!isRecord(operatorList) || !Array.isArray(operatorList.fnArray) || !Array.isArray(operatorList.argsArray)) return new Set();
  const { fnArray, argsArray } = operatorList as { fnArray: unknown[]; argsArray: unknown[] };
  let font = "";
  let mode = 0;
  let annotation = 0;
  const saved: number[] = [];
  fnArray.forEach((op, index) => {
    const args = argsArray[index];
    const first = Array.isArray(args) ? args[0] : undefined;
    if (op === TEXT_OPS.save || op === TEXT_OPS.paintFormXObjectBegin) saved.push(mode);
    else if (op === TEXT_OPS.restore || op === TEXT_OPS.paintFormXObjectEnd) mode = saved.pop() ?? 0;
    else if (op === TEXT_OPS.beginAnnotation) annotation += 1;
    else if (op === TEXT_OPS.endAnnotation) annotation = Math.max(0, annotation - 1);
    else if (op === TEXT_OPS.setFont && typeof first === "string") font = first;
    else if (op === TEXT_OPS.setTextRenderingMode && typeof first === "number") mode = first;
    else if (typeof op === "number" && SHOW_TEXT.has(op) && annotation === 0) modes.set(font, (modes.get(font) ?? new Set()).add(mode));
  });
  return new Set([...modes].filter(([, used]) => [...used].every((value) => (value & 3) === 3)).map(([name]) => name));
}

function textItemsOf(page: PdfPage, items: readonly RawTextItem[], invisible: ReadonlySet<string>): PdfTextItem[] {
  return items.map((item) => ({
    text: item.str,
    x: numberAt(item.transform, 4),
    y: numberAt(item.transform, 5),
    width: item.width,
    height: item.height,
    font: fontName(page, item.fontName),
    // The full matrix, so that the layout can find rotated or skewed text.
    transform: [0, 1, 2, 3, 4, 5].map((index) => numberAt(item.transform, index)),
    ...(invisible.has(item.fontName) ? { invisible: true } : {}),
  }));
}

// The glyphs of a ticked and an empty form field box. The glyph map knows them in any font (pdf-glyphs.ts).
const FIELD_TICKED = "\u2612";
const FIELD_EMPTY = "\u2610";
// The line height of a text field value, in font sizes (LINE_FACTOR of pdf.js), and the share of the descent.
const LINE_FACTOR = 1.35;
const DESCENT_FACTOR = 0.35;
// The font size of pdf.js for the line height of an automatic multi-line value.
const AUTO_LINE_SIZE = 12;
// The horizontal padding of pdf.js.
const H_PADDING = 2;
// The width of a character of a value, in font sizes: an estimate, because the glyph widths of the field font are not
// read.
const CHAR_WIDTH = 0.5;
// Printed text is on the line of a value when its baseline is within this many text heights (SAME_LINE of the layout).
const SAME_LINE = 0.3;
// A rectangle may pass the edge of the page by this much, in PDF units, for a rounding error.
const PAGE_EDGE = 0.5;
// The line breaks of a value.
const LINE_BREAKS = /\r\n|[\r\n\u0085\u2028\u2029]/gu;
// The C0 and C1 control characters other than tab, and the bidi controls (review O2). Line breaks go before this.
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu;
// The /DA font names of symbol fonts (review R3): a value in one of them shows symbols, not its characters.
const SYMBOL_FONT = /zadb|zapf|dingbat|symb|wingding|webding/i;

type Rect = { x1: number; y1: number; x2: number; y2: number };

// What a widget shows. text: the lines of a value, whether pdf.js draws them from the top (a multi-line field), the font
// size of /DA (0 for an automatic size), the alignment (/Q), and the text position of the appearance, or null. box: a
// check box or a radio button. refuse: a value that code cannot place. null: nothing, such as an empty field, a push
// button, or a signature field.
type FieldShows =
  | { kind: "text"; lines: string[]; multiLine: boolean; size: number; align: number; drawn: { dx: number; dy: number } | null }
  | { kind: "box"; ticked: boolean; radio: { group: string; value: string } | null }
  | "refuse"
  | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The font size of /DA, or 0 when it is automatic or not a size.
function fontSizeOf(field: Record<string, unknown>): number {
  const data = field.defaultAppearanceData;
  const size = isRecord(data) ? data.fontSize : undefined;
  return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0;
}

// True when the /DA font is a symbol font (review R3).
function symbolFont(field: Record<string, unknown>): boolean {
  const data = field.defaultAppearanceData;
  return isRecord(data) && typeof data.fontName === "string" && SYMBOL_FONT.test(data.fontName);
}

// True when the field has a Format or Keystroke action (review R2). Such an action can show other text than the value.
// pdf.js gives a Map. A copy of the data can give a plain object.
function formatAction(field: Record<string, unknown>): boolean {
  const actions = field.actions;
  if (actions instanceof Map) return actions.has("Format") || actions.has("Keystroke");
  return isRecord(actions) && ("Format" in actions || "Keystroke" in actions);
}

// The text of a value with no control character (review O2).
function clean(text: string): string {
  return text.replace(CONTROLS, "");
}

// The lines of a value: each line break starts a line in a multi-line field, else each line break goes (review R5).
function valueLines(value: string, multiLine: boolean): string[] {
  const trimmed = value.trimEnd();
  return (multiLine ? trimmed.split(LINE_BREAKS) : [trimmed.replace(LINE_BREAKS, "")]).map(clean);
}

// The text of the appearance and its position (review R2, second review). The appearance text is what the page shows,
// so Assist writes it, also when it differs from the value, such as a formatted amount. Null when the field has no
// appearance text. "refuse" when the position is missing or not finite.
function appearanceText(field: Record<string, unknown>): { lines: string[]; dx: number; dy: number } | null | "refuse" {
  const content = field.textContent;
  if (!Array.isArray(content) || !content.every((line) => typeof line === "string")) return null;
  const lines = content.map((line) => clean(line.replace(LINE_BREAKS, "")).trimEnd());
  if (lines.every((line) => line.trim() === "")) return null;
  const position = field.textPosition;
  if (!Array.isArray(position) || position.length < 2) return "refuse";
  const [dx, dy] = position;
  return typeof dx === "number" && typeof dy === "number" && Number.isFinite(dx) && Number.isFinite(dy) ? { lines, dx, dy } : "refuse";
}

// The display value of a choice: the display value of the option whose export value it is, else the value itself.
function choiceText(field: Record<string, unknown>, value: string): string {
  const options = Array.isArray(field.options) ? field.options.filter(isRecord) : [];
  const option = options.find((entry) => entry.exportValue === value);
  return option !== undefined && typeof option.displayValue === "string" ? option.displayValue : value;
}

// What a text or combo field shows. The appearance text and its position when pdf.js gives them. Else the value, which
// pdf.js draws: a Format or Keystroke action could change it, so such a field is refused.
function textShows(field: Record<string, unknown>, lines: string[], multiLine: boolean): FieldShows {
  const appearance = appearanceText(field);
  if (appearance === "refuse") return "refuse";
  const align = typeof field.textAlignment === "number" ? field.textAlignment : 0;
  if (appearance !== null) {
    if (symbolFont(field)) return "refuse";
    const drawn = { dx: appearance.dx, dy: appearance.dy };
    return { kind: "text", lines: appearance.lines, multiLine: multiLine || appearance.lines.length > 1, size: fontSizeOf(field), align, drawn };
  }
  if (lines.every((line) => line.trim() === "")) return null;
  if (formatAction(field) || symbolFont(field)) return "refuse";
  return { kind: "text", lines, multiLine, size: fontSizeOf(field), align, drawn: null };
}

function fieldShows(field: Record<string, unknown>): FieldShows {
  if (field.subtype !== "Widget" || field.hidden === true) return null;
  const value = field.fieldValue;
  if (field.fieldType === "Tx") {
    if (field.password === true || typeof value !== "string") return null;
    const multiLine = field.multiLine === true;
    return textShows(field, valueLines(value, multiLine), multiLine);
  }
  if (field.fieldType === "Ch") {
    const values = (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
    if (values.length === 0) return null;
    // A list box shows its options, with the selected ones marked. Code cannot tell its look (review O3).
    if (field.combo !== true) return "refuse";
    return textShows(field, valueLines(values.map((entry) => choiceText(field, entry)).join(", "), false), false);
  }
  if (field.fieldType === "Btn" && field.pushButton !== true && (field.checkBox === true || field.radioButton === true)) {
    // The value of the on state: the export value of a check box, the button value of a radio button.
    const on = field.checkBox === true ? field.exportValue : field.buttonValue;
    const ticked = typeof value === "string" && value !== "Off" && typeof on === "string" && value === on;
    const radio = field.radioButton === true && typeof value === "string" && value !== "Off" ? { group: typeof field.fieldName === "string" ? field.fieldName : "", value } : null;
    return { kind: "box", ticked, radio };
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

// The x of a line of a value by the alignment of its field, from the estimated width of the line.
function alignedX(rect: Rect, align: number, width: number): number {
  if (align === 2) return rect.x2 - H_PADDING - width;
  if (align === 1) return rect.x1 + (rect.x2 - rect.x1 - width) / 2;
  return rect.x1 + H_PADDING;
}

// The items of what a widget shows, where pdf.js draws them. The width of a line of text is an estimate of its text
// (review C1). A box: the rectangle, with the glyph of its state. A single line of text: at the text position of the
// appearance when pdf.js gives one, else centred, at the x of its alignment (review R4). Multiple lines: one item for
// each line, one under the other, the last at the text position, else the first at the top. The font size is the height.
// Null when code cannot place the lines: a size that is not over 0, or lines that do not fit in the rectangle.
function fieldItems(shows: Exclude<FieldShows, "refuse" | null>, rect: Rect): PdfTextItem[] | null {
  const width = rect.x2 - rect.x1;
  const height = rect.y2 - rect.y1;
  if (shows.kind === "box") {
    return [{ text: shows.ticked ? FIELD_TICKED : FIELD_EMPTY, x: rect.x1, y: rect.y1, width, height, font: FORM_FIELD_FONT }];
  }
  const count = shows.lines.length;
  const single = !shows.multiLine;
  const autoLines = Math.max(Math.round((height - 2) / (AUTO_LINE_SIZE * LINE_FACTOR)), count);
  const size = shows.size > 0 ? shows.size : single ? (height - 2) / LINE_FACTOR : (height - 2) / autoLines / LINE_FACTOR;
  if (!(size > 0)) return null;
  const pitch = LINE_FACTOR * size;
  const estimate = (line: string) => [...line].length * CHAR_WIDTH * size;
  let baselines: number[];
  if (shows.drawn !== null) {
    const last = rect.y1 + shows.drawn.dy;
    baselines = shows.lines.map((_, index) => last + (count - 1 - index) * pitch);
  } else if (single) {
    baselines = [rect.y1 + (height - pitch) / 2 + DESCENT_FACTOR * size];
  } else {
    const first = rect.y2 - Math.min(Math.floor((height - size) / 2), 1) - size;
    baselines = shows.lines.map((_, index) => first - index * pitch);
    if (baselines[count - 1]! < rect.y1) return null;
  }
  return shows.lines.flatMap((line, index) => {
    if (line.trim() === "") return [];
    let lineWidth = estimate(line);
    let x = alignedX(rect, shows.align, lineWidth);
    if (shows.drawn !== null && (single || shows.align === 0)) {
      x = rect.x1 + shows.drawn.dx;
      // A right or centred single line ends where its alignment ends it, so its width is known.
      if (single && shows.align === 2) lineWidth = rect.x2 - H_PADDING - x;
      if (single && shows.align === 1) lineWidth = 2 * (rect.x1 + width / 2 - x);
      if (!(lineWidth > 0)) lineWidth = estimate(line);
    }
    return [{ text: line, x, y: baselines[index]!, width: lineWidth, height: size, font: FORM_FIELD_FONT, fieldLine: index }];
  });
}

// True when printed text stands inside the widget on the line of a value (review R4). The value would mix with it.
function coversText(printed: readonly PdfTextItem[], rect: Rect, values: readonly PdfTextItem[]): boolean {
  return values.some((value) =>
    printed.some(
      (item) =>
        item.text.trim() !== "" &&
        item.x < rect.x2 &&
        item.x + item.width > rect.x1 &&
        Math.abs(item.y - value.y) <= SAME_LINE * Math.max(item.height, value.height),
    ),
  );
}

// The form field values of a page (Task 18d). values counts each text value and each ticked box. A field value is
// untrusted text: it goes into the transcript as text only, with no control character, through the character checks
// of the page text. unplaced is true when code cannot place a field value, or pdf.js cannot give the annotations: the
// page is then not read, and the vision model takes it. A field that shows nothing is never a reason. A radio group
// with a value needs exactly one ticked button on the page (review O1).
async function formFieldsOf(page: PdfPage, printed: readonly PdfTextItem[]): Promise<{ items: PdfTextItem[]; values: number; unplaced: boolean }> {
  let annotations: unknown[];
  try {
    annotations = await page.getAnnotations({ intent: "display" });
  } catch {
    return { items: [], values: 0, unplaced: true };
  }
  const items: PdfTextItem[] = [];
  let values = 0;
  let unplaced = false;
  const radios = new Map<string, { value: string; ticked: number }>();
  for (const field of Array.isArray(annotations) ? annotations.filter(isRecord) : []) {
    const shows = fieldShows(field);
    if (shows === null) continue;
    const rect = shows === "refuse" ? null : placedRect(field, page);
    const placed = shows === "refuse" || rect === null ? null : fieldItems(shows, rect);
    if (shows === "refuse" || rect === null || placed === null || (shows.kind === "text" && coversText(printed, rect, placed))) {
      unplaced = true;
      continue;
    }
    if (shows.kind === "box" && shows.radio !== null) {
      const key = `${shows.radio.group}\u0000${shows.radio.value}`;
      const group = radios.get(key) ?? { value: shows.radio.value, ticked: 0 };
      radios.set(key, { ...group, ticked: group.ticked + (shows.ticked ? 1 : 0) });
    }
    items.push(...placed);
    if (shows.kind === "text" ? placed.length > 0 : shows.ticked) values += 1;
  }
  if ([...radios.values()].some((group) => group.ticked !== 1)) unplaced = true;
  return { items, values, unplaced };
}

// The text items of one page, with the form field values. The vision fallback (Task 18c) reads the option words of a
// page from them.
export async function readPageText(page: PdfPage, number: number): Promise<PdfPageText> {
  const content = await page.getTextContent();
  const items = content.items.filter(isTextItem);
  // The operator list sends the font names and gives the render modes (Task 18e). A page with no text needs none.
  const operatorList = items.some((item) => item.str.trim() !== "") ? await page.getOperatorList() : null;
  const printed = textItemsOf(page, items, invisibleFonts(operatorList));
  const fields = await formFieldsOf(page, printed);
  return { page: number, items: [...printed, ...fields.items], formFields: { values: fields.values, unplaced: fields.unplaced } };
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
  return { ok: true, text, pages: pages.length, unread, formFieldValues };
}
