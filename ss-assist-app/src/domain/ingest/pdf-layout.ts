import { boxGlyph, codePointName, safeFontName, type TickState } from "./pdf-glyphs";

// The text of a PDF as a transcript of its pages, in layout mode (slice 5 Task 18b). Nic decided on 2026-11-27, after
// three reviews: code writes what is on the page and makes no claim about it. It does not decide what is a label, a
// value, a pair, a header, a heading, or a table, and it attaches a tick box to nothing. The model reads the transcript.
//
// The transcript of a page, as pdftotext -layout writes it:
// - A "Page N" marker line, then the lines of the page in reading order, top to bottom. A blank line between pages.
// - A line is the items whose baselines are within 0.3 text heights of the first item of the line, in x order.
// - Each page has a character grid. The character width is the 10th percentile of the points per character of the text
//   items of the page (review of 2026-11-27). A low percentile gives each item at least as many columns as it has
//   characters, so that an item of narrow letters seldom pushes the item after it. The column of an item is
//   round((x - left) / width), where left is the x of the leftmost item of the page. So a line in a right column stays
//   indented, and a box stands under the column of its header.
// - A tick box joins the nearest text line whose baseline is within 0.5 of the text height of the box's baseline. When a
//   second line is less than 0.1 text heights further away, the box is between two lines, and the page is not read.
// - A box between two lines of one wrapped label joins the upper line (Task 9m, Nic approved the risk on 2026-11-29).
//   This applies only when the box is near no line or as near two lines, and all of these are true: the two lines are
//   adjacent, with baselines at most 1.3 text heights apart; the box is within 0.1 text heights of their midpoint;
//   neither line has a box of its own; and on each line the text item nearest left of the box has the same x, within
//   one character width (the label column, review R3). The two lines of a pair then count as lines with a box: a line
//   that two pairs share makes the page not read (review R2). Risk: two short options of a tight list with one box
//   between them look the same.
// - Each item starts at its column, after spaces. An item that touches the item before it, at under 0.15 text heights,
//   joins it with no space, as inside a word that pdf.js gives as two items. An item whose column is the end of the line so far gets one space, a word space, and
//   lands one column late. An item whose column is before the end of the line so far is pushed: it gets one space.
// - The column is at most 300, so that a page with a wide layout or a tiny character width cannot make a long line.
// - Each tick box glyph is "[x]" or "[ ]" where it stands, from the glyph map (pdf-glyphs.ts).
//
// The guard of the columns, on a page with a tick box. On a line with a box, each item must land in its own column: a
// late item, by a word space too, could put a tick under the wrong header (review of 2026-11-27, round 5, probe 1c with
// "Y" and "N" 3 columns apart). On a line with no box, such as a header line, a pushed item is late, but a word space
// is not. An item past column 300 could merge columns. So the page is not read. A page with no box keeps a late item and
// the cap, and never drops text. A line with no box below the last line with a box, whose items are all below 0.85
// times the median text height of the page, is measured again with its own character width (Task 9m). A footer in a
// smaller font is pushed on the grid of the page, but it is in place on its own grid, so it does not refuse the page.
// A header line in the body height, and a small-font column header over the boxes, keep the refusal.
//
// A page is not read when it has no text layer, a box-like glyph that the map does not know, text that is rotated,
// skewed, upside down, or mirrored, a tick box near no text line or near two, or a column shift or a column past the cap
// on a page with a box. Reading order needs upright text. An italic shear keeps the baseline, so it reads. Code never
// moves a box to another line. A page not read has its marker, a "(Not read. ...)" line, and an UnreadPage entry. The
// vision fallback (Task 18c) takes that list.
//
// The values of the form fields of a page (Task 18d). pdf-text.ts reads them with page.getAnnotations() and gives each
// one as an item in FORM_FIELD_FONT, where pdf.js draws it. They go through the same rules and the same character
// checks as the page text, so each value stands beside its label. A page with a value that code cannot place is not
// read (form-field): pdf-text.ts finds most cases, and the layout refuses two values that overlap (review C1), and a
// value whose first line joins no printed line, unless it stands under the printed line that owns it (review R1). Two values that touch get one space between them. A page whose only
// text is field values has no text layer: a value with no label is not a transcript of the page, so the page goes to
// the vision model with the reason no-text. formFieldValues counts the values of the pages read.
//
// Invisible text (Task 18e). pdf.js gives text in render mode 3 or 7 like visible text. An invisible item that lies on
// visible text of its line is left out (shownItems). A real form had such a copy of its headings, which pushed the
// items of their lines and refused the page with column-shift. An invisible item on no visible text stays.

export type PdfTextItem = {
  text: string;
  // The origin of the item, in PDF units, with y up from the bottom of the page.
  x: number;
  y: number;
  width: number;
  height: number;
  // The PDF name of the font, such as "FAAADJ+Wingdings-Regular", or "" when pdf.js gives no name.
  font: string;
  // The text matrix of pdf.js [a, b, c, d, e, f]. Upright text has b and c 0, and a and d over 0.
  transform?: readonly number[];
  // The line of a form field value that the item holds, 0 for the first (Task 18d review R1). Only for an item in
  // FORM_FIELD_FONT.
  fieldLine?: number;
  // True when the font of the item draws only invisible text on the page, in render mode 3 or 7 (Task 18e). pdf-text.ts
  // sets it from the operator list of the page.
  invisible?: boolean;
};

// formFields (Task 18d): values is the count of the field values of the page, such as a text value or a ticked box.
// unplaced is true when code could not place a field value of the page.
export type PdfPageText = { page: number; items: readonly PdfTextItem[]; formFields?: { values: number; unplaced: boolean } };

// The font name of an item that holds a form field value (Task 18d). It is not the name of a font of the file.
export const FORM_FIELD_FONT = "Assist form field";

export type UnreadReason = "no-text" | "unknown-glyph" | "rotated-text" | "box-own-line" | "box-between-lines" | "column-shift" | "column-cap" | "form-field";

// A page that code could not read, with a fixed reason. The detail names a code point and a safe font name at most.
export type UnreadPage = { page: number; reason: UnreadReason; detail: string };

// formFieldValues is the count of the form field values of the pages read (Task 18d).
export type PdfLayout = { text: string; unread: UnreadPage[]; formFieldValues: number };

export const UNREAD_TEXT = {
  noText: "The page has no text layer.",
  unknownGlyph: (codePoint: string, font: string | null) =>
    `The page has a box glyph that Assist does not know: ${codePoint} in ${font ?? "a font with no name"}.`,
  rotatedText: "The page has rotated or skewed text.",
  boxOwnLine: "The page has a tick box on a line with no text.",
  boxBetweenLines: "The page has a tick box between two lines of text.",
  columnShift: "The page has a tick box or a column header that the layout would move to another column.",
  columnCap: "The page has a tick box and text past column 300.",
  formField: "The page has a form field value that Assist cannot place.",
} as const;

// One item of a line, with its text as the transcript writes it. chars is the count of characters of the item in the
// PDF, for the character width. box is true for an item that is one tick box. marks is true for an item with a box.
// field is true for a form field value (Task 18d). Its width is an estimate of its text, and a box has the size of its
// widget.
// firstLine is true for the first line of a form field value (review R1).
type Cell = { text: string; x: number; right: number; y: number; h: number; chars: number; box: boolean; marks: boolean; field: boolean; firstLine: boolean };

type PageRead = { ok: true; lines: string[] } | { ok: false; unread: UnreadPage };

// Items on one line are within this many text heights of the first item of the line.
const SAME_LINE = 0.3;
// A box joins a text line within this many text heights of the line.
const BOX_LINE = 0.5;
// A box is as near two lines when the second is less than this many text heights further away.
const BOX_TIE = 0.1;
// The largest distance between the baselines of two lines of one wrapped label, in text heights (Task 9m).
const LABEL_PITCH = 1.3;
// The largest distance of a box from the midpoint of two lines of one wrapped label, in text heights (Task 9m).
const LABEL_MIDPOINT = 0.1;
// A line of small text has every item below this share of the median text height of the page (Task 9m).
const SMALL_TEXT = 0.85;
// The percentile of the points per character that gives the character width.
const CHAR_PERCENTILE = 0.1;
// b and c of a text matrix under this share of a count as 0.
const MATRIX_ZERO = 1e-6;
// The largest italic shear: c over d.
const ITALIC_SHEAR = 0.35;
// An item at under this many text heights from the item before it touches it.
const WORD_GAP = 0.15;
// A form field value with no printed text on its line can stand under its owner within this many text heights, and
// the next printed line below must be further away by more than OWNER_MARGIN text heights (Task 18d, second review).
// Nic raised OWNER_ABOVE from 1.6 to 3.5 on 2026-11-30 (Task 18e): the values of a real form stand 2.6 to 3.3 text
// heights under their labels.
const OWNER_ABOVE = 3.5;
const OWNER_MARGIN = 0.25;
// The largest column of the grid.
export const MAX_COLUMN = 300;
// The character width of a page with no text item to measure, in PDF units.
const DEFAULT_CHAR_WIDTH = 5;

function tickMark(state: TickState): string {
  return state === "ticked" ? "[x]" : "[ ]";
}

function heightOf(item: PdfTextItem): number {
  return item.height > 0 ? item.height : 10;
}

// True for text that is not upright: rotated, skewed, upside down, or mirrored. b and c under 1e-6 of a are 0, as a
// rounding error. An italic shear (b 0, c at most 0.35 of d) keeps the text on its baseline from left to right.
function notUpright(item: PdfTextItem): boolean {
  const transform = item.transform;
  if (transform === undefined) return false;
  const [a = 1, b = 0, c = 0, d = 1] = transform;
  if (a <= 0 || d <= 0) return true;
  const zero = (value: number) => Math.abs(value) < MATRIX_ZERO * Math.abs(a);
  if (!zero(b)) return true;
  return !zero(c) && Math.abs(c) > ITALIC_SHEAR * d;
}

function unread(page: number, reason: UnreadReason, detail: string): PageRead {
  return { ok: false, unread: { page, reason, detail } };
}

// The cells of the page, with each known box glyph written in place.
function cellsOf(page: PdfPageText): { ok: true; cells: Cell[] } | { ok: false; read: PageRead } {
  const cells: Cell[] = [];
  for (const item of page.items) {
    // The space character of a symbol font is a space.
    const raw = [...item.text].map((char) => (boxGlyph(item.font, char) === "space" ? " " : char)).join("");
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    if (notUpright(item)) return { ok: false, read: unread(page.page, "rotated-text", UNREAD_TEXT.rotatedText) };
    let text = "";
    let boxes = 0;
    for (const char of raw) {
      const glyph = boxGlyph(item.font, char);
      if (glyph === "unknown") {
        return { ok: false, read: unread(page.page, "unknown-glyph", UNREAD_TEXT.unknownGlyph(codePointName(char), safeFontName(item.font))) };
      }
      if (glyph === "ticked" || glyph === "empty") {
        boxes += 1;
        text += tickMark(glyph);
      } else text += char;
    }
    const chars = [...item.text].length;
    const box = boxes > 0 && boxes === [...trimmed].length;
    const field = item.font === FORM_FIELD_FONT;
    cells.push({ text: text.replace(/\s+/gu, " "), x: item.x, right: item.x + item.width, y: item.y, h: heightOf(item), chars, box, marks: boxes > 0, field, firstLine: field && (item.fieldLine ?? 0) === 0 });
  }
  return { ok: true, cells };
}

// The lines of the page, top first, each with its cells from left to right. Text cells make the lines. Each box joins
// the nearest text line within 0.5 text heights of it. A box near no text line, or as near two, joins the upper line
// of a wrapped label when it is at the midpoint of two lines of the label (Task 9m). Else it gives a reason not to read.
// charWidth is the character width of the page, for the x of the first item of each line.
function linesOf(cells: readonly Cell[], charWidth: number): { ok: true; lines: Cell[][] } | { ok: false; reason: "box-own-line" | "box-between-lines" } {
  const sorted = [...cells].filter((cell) => !cell.box).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { anchor: Cell; cells: Cell[] }[] = [];
  for (const cell of sorted) {
    const line = lines[lines.length - 1];
    if (line !== undefined && Math.abs(line.anchor.y - cell.y) <= SAME_LINE * Math.max(line.anchor.h, cell.h)) line.cells.push(cell);
    else lines.push({ anchor: cell, cells: [cell] });
  }
  // The boxes that are near no line or as near two, with the reason that applies when no label takes them.
  const between: { box: Cell; reason: "box-own-line" | "box-between-lines" }[] = [];
  for (const box of cells.filter((cell) => cell.box)) {
    const near = lines
      .map((line) => ({ line, distance: Math.abs(line.anchor.y - box.y) }))
      .filter(({ line, distance }) => distance <= BOX_LINE * line.anchor.h)
      .sort((a, b) => a.distance - b.distance);
    const [nearest, second] = near;
    if (nearest === undefined) between.push({ box, reason: "box-own-line" });
    else if (second !== undefined && second.distance - nearest.distance < BOX_TIE * nearest.line.anchor.h) between.push({ box, reason: "box-between-lines" });
    else nearest.line.cells.push(box);
  }
  // A line has a box of its own when a box joined it above, or when one of its text items holds a box.
  const ownBox = new Set(lines.filter((line) => line.cells.some((cell) => cell.marks)));
  // The x of the text item of a line nearest left of the box: the label column (review R3). Null when the line has no
  // text item left of the box.
  const labelX = (line: { cells: Cell[] }, box: Cell): number | null => {
    const left = line.cells.filter((cell) => !cell.box && cell.x < box.x);
    return left.length === 0 ? null : Math.max(...left.map((cell) => cell.x));
  };
  // The upper line of each pair, by its index, with the boxes that join it.
  const pairs = new Map<number, Cell[]>();
  for (const { box, reason } of between) {
    // The adjacent lines above and below the box. lines is in order from the top.
    const below = lines.findIndex((line) => line.anchor.y < box.y);
    const upper = below > 0 ? lines[below - 1] : undefined;
    const lower = below > 0 ? lines[below] : undefined;
    if (upper === undefined || lower === undefined) return { ok: false, reason };
    const height = Math.min(upper.anchor.h, lower.anchor.h);
    const midpoint = (upper.anchor.y + lower.anchor.y) / 2;
    const [upperX, lowerX] = [labelX(upper, box), labelX(lower, box)];
    const label =
      upper.anchor.y - lower.anchor.y <= LABEL_PITCH * height &&
      Math.abs(box.y - midpoint) <= LABEL_MIDPOINT * height &&
      !ownBox.has(upper) &&
      !ownBox.has(lower) &&
      upperX !== null &&
      lowerX !== null &&
      Math.abs(upperX - lowerX) <= charWidth;
    if (!label) return { ok: false, reason };
    pairs.set(below - 1, [...(pairs.get(below - 1) ?? []), box]);
  }
  // Review R2: the lines of an attached pair count as lines with a box. So a line that two pairs share, such as an
  // option of a tight list with a midpoint box above it and below it, makes the page not read. pairs holds the index
  // of each upper line, so two pairs share a line when their indexes are adjacent.
  for (const index of pairs.keys()) if (pairs.has(index + 1)) return { ok: false, reason: "box-own-line" };
  for (const [index, boxes] of pairs) lines[index]!.cells.push(...boxes);
  return { ok: true, lines: lines.map((line) => [...line.cells].sort((a, b) => a.x - b.x)) };
}

// The 10th percentile of the points per character of the text items of the page. Boxes do not count, because "[x]"
// is not their width in the PDF. Form field values do not count, because their width is an estimate.
function charWidthOf(cells: readonly Cell[]): number {
  const widths = cells
    .filter((cell) => !cell.box && !cell.field && cell.chars > 0 && cell.right > cell.x)
    .map((cell) => (cell.right - cell.x) / cell.chars)
    .sort((a, b) => a - b);
  const low = widths[Math.floor(CHAR_PERCENTILE * (widths.length - 1))];
  return low !== undefined && low > 0 ? low : DEFAULT_CHAR_WIDTH;
}

// The median text height of the text items of the page. Boxes and form field values do not count.
function medianHeight(cells: readonly Cell[]): number {
  const heights = cells
    .filter((cell) => !cell.box && !cell.field)
    .map((cell) => cell.h)
    .sort((a, b) => a - b);
  const middle = heights.length >> 1;
  return heights.length % 2 === 1 ? heights[middle]! : (heights[middle - 1]! + heights[middle]!) / 2;
}

// overlap is true when two form field values of the line overlap (Task 18d review C1).
type LineText = { text: string; shifted: boolean; capped: boolean; overlap: boolean };

// The text of one line in layout mode. shifted is true when an item lands late: on a line with a box, any item that
// lands right of its own column, by a word space too. On a line with no box, a pushed item, but not a word space.
// capped is true when an item is past column 300. Two form field values never join: when they touch, one space
// stands between them, and when they overlap, overlap is true (Task 18d review C1).
function lineText(cells: readonly Cell[], left: number, charWidth: number): LineText {
  const boxLine = cells.some((cell) => cell.marks);
  let text = "";
  let shifted = false;
  let capped = false;
  let overlap = false;
  let previous: Cell | undefined;
  for (const cell of cells) {
    const own = Math.max(0, Math.round((cell.x - left) / charWidth));
    if (own > MAX_COLUMN) capped = true;
    const column = Math.min(MAX_COLUMN, own);
    const word = previous === undefined ? cell.text.trimStart() : cell.text;
    let before: string;
    let pushed = false;
    let fieldSpace = false;
    if (previous === undefined) before = " ".repeat(column);
    else {
      const gap = cell.x - previous.right;
      const touch = WORD_GAP * Math.max(previous.h, cell.h);
      const spaced = /\s$/u.test(text) || /^\s/u.test(word);
      const fields = previous.field && cell.field;
      if (fields && gap < -touch) overlap = true;
      if (fields && Math.abs(gap) <= touch) {
        before = spaced ? "" : " ";
        fieldSpace = true;
      } else if (Math.abs(gap) <= touch) before = "";
      else if (gap > touch && column > text.length) before = " ".repeat(column - text.length);
      else {
        // A word space when the column is the end of the line so far. Else the item is pushed.
        pushed = !(gap > touch && column === text.length);
        before = spaced ? "" : " ";
      }
    }
    const placed = text.length + before.length;
    if (!fieldSpace && (boxLine ? placed > column : pushed)) shifted = true;
    text += before + word;
    previous = cell;
  }
  return { text: text.trimEnd(), shifted, capped, overlap };
}

// The printed cells of a line: no box and no form field value.
function printedCells(line: readonly Cell[]): Cell[] {
  return line.filter((cell) => !cell.box && !cell.field);
}

// True when a line of form field values with no printed text stands under the printed line that owns it (Task 18d,
// second review): the nearest printed line above is within 3.5 text heights (Task 18e), its x range overlaps the x range of the
// values, and the nearest printed line below is further away than the line above by more than 0.25 text heights.
// lines is in order from the top.
function ownedFromAbove(lines: readonly Cell[][], index: number): boolean {
  const values = lines[index]!.filter((cell) => cell.field && !cell.box);
  if (values.length === 0) return false;
  const y = Math.min(...values.map((cell) => cell.y));
  const top = Math.max(...values.map((cell) => cell.y));
  const height = Math.max(...values.map((cell) => cell.h));
  const [left, right] = [Math.min(...values.map((cell) => cell.x)), Math.max(...values.map((cell) => cell.right))];
  const above = lines.slice(0, index).reverse().map(printedCells).find((cells) => cells.length > 0);
  if (above === undefined) return false;
  const aboveDistance = Math.min(...above.map((cell) => cell.y)) - top;
  const overlaps = Math.min(...above.map((cell) => cell.x)) < right && Math.max(...above.map((cell) => cell.right)) > left;
  if (aboveDistance <= 0 || aboveDistance > OWNER_ABOVE * height || !overlaps) return false;
  const below = lines.slice(index + 1).map(printedCells).find((cells) => cells.length > 0);
  if (below === undefined) return true;
  const belowDistance = y - Math.max(...below.map((cell) => cell.y));
  return belowDistance > aboveDistance + OWNER_MARGIN * height;
}

// The items that the page shows (Task 18e). An invisible item that lies on a visible printed item of its line is left
// out: the page shows the visible text there, and the copy would push the items of the line. An invisible item on no
// visible text stays, such as the text layer of a scan.
function shownItems(items: readonly PdfTextItem[]): PdfTextItem[] {
  const visible = items.filter((item) => item.invisible !== true && item.font !== FORM_FIELD_FONT && item.text.trim() !== "");
  const onVisible = (item: PdfTextItem) =>
    visible.some(
      (other) =>
        Math.abs(other.y - item.y) <= SAME_LINE * Math.max(heightOf(other), heightOf(item)) &&
        other.x < item.x + item.width &&
        item.x < other.x + other.width,
    );
  return items.filter((item) => item.invisible !== true || !onVisible(item));
}

function readPage(page: PdfPageText): PageRead {
  if (page.formFields?.unplaced === true) return unread(page.page, "form-field", UNREAD_TEXT.formField);
  const read = cellsOf({ ...page, items: shownItems(page.items) });
  if (!read.ok) return read.read;
  const { cells } = read;
  // A page whose only text is form field values has no text layer (Task 18d).
  if (cells.every((cell) => cell.field)) return unread(page.page, "no-text", UNREAD_TEXT.noText);
  const charWidth = charWidthOf(cells);
  const grouped = linesOf(cells, charWidth);
  if (!grouped.ok) {
    return grouped.reason === "box-own-line"
      ? unread(page.page, "box-own-line", UNREAD_TEXT.boxOwnLine)
      : unread(page.page, "box-between-lines", UNREAD_TEXT.boxBetweenLines);
  }
  // Review R1: the first line of a form field value stands on a line with printed text, such as its label, or under the
  // printed line that owns it. A value between two label lines could belong to either.
  if (grouped.lines.some((line, index) => line.some((cell) => cell.firstLine) && line.every((cell) => cell.box || cell.field) && !ownedFromAbove(grouped.lines, index))) {
    return unread(page.page, "form-field", UNREAD_TEXT.formField);
  }
  const left = Math.min(...cells.map((cell) => cell.x));
  const small = SMALL_TEXT * medianHeight(cells);
  // The index of the last line with a box, from the top, or -1 (review R4).
  const lastBoxLine = grouped.lines.reduce((last, line, index) => (line.some((cell) => cell.marks) ? index : last), -1);
  const lines = grouped.lines.map((line, index) => {
    const text = lineText(line, left, charWidth);
    // A line with no box keeps the text of the grid of the page. A pushed item does not refuse the page when the line
    // is below the last line with a box, every item of the line is small text, and the line is in place on the grid of
    // its own character width, such as a footer in a smaller font (Task 9m). A line in the body height, such as a header
    // line, and a small-font column header over the boxes (review R4) keep the refusal.
    if (!text.shifted || index <= lastBoxLine || !line.every((cell) => cell.h < small)) return text;
    return { ...text, shifted: lineText(line, left, charWidthOf(line)).shifted };
  });
  if (lines.some((line) => line.overlap)) return unread(page.page, "form-field", UNREAD_TEXT.formField);
  if (cells.some((cell) => cell.marks)) {
    if (lines.some((line) => line.capped)) return unread(page.page, "column-cap", UNREAD_TEXT.columnCap);
    if (lines.some((line) => line.shifted)) return unread(page.page, "column-shift", UNREAD_TEXT.columnShift);
  }
  return { ok: true, lines: lines.map((line) => line.text) };
}

// The block of a page not read in the transcript: its marker and a "(Not read. ...)" line. The vision fallback (Task
// 18c) puts the text of the vision model in place of this block.
export function unreadBlock(unread: UnreadPage): string {
  return `Page ${unread.page}\n(Not read. ${unread.detail})`;
}

// The transcript of the pages, in page order, and the pages that code could not read.
export function layoutPdf(pages: readonly PdfPageText[]): PdfLayout {
  const notRead: UnreadPage[] = [];
  const blocks: string[] = [];
  let formFieldValues = 0;
  for (const page of pages) {
    const read = readPage(page);
    if (read.ok) {
      blocks.push([`Page ${page.page}`, ...read.lines].join("\n"));
      formFieldValues += page.formFields?.values ?? 0;
    } else {
      notRead.push(read.unread);
      blocks.push(unreadBlock(read.unread));
    }
  }
  return { text: blocks.join("\n\n"), unread: notRead, formFieldValues };
}
