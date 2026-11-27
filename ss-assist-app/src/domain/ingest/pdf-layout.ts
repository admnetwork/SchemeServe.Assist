import { boxGlyph, codePointName, safeFontName, type TickState } from "./pdf-glyphs";

// The text of a PDF as a transcript of its pages, in layout mode (slice 5 Task 18b). Nic decided on 2026-11-27, after
// three reviews: code writes what is on the page and makes no claim about it. It does not decide what is a label, a
// value, a pair, a header, a heading, or a table, and it attaches a tick box to nothing. The model reads the transcript.
//
// The transcript of a page, as pdftotext -layout writes it:
// - A "Page N" marker line, then the lines of the page in reading order, top to bottom. A blank line between pages.
// - A line is the items whose baselines are within 0.3 text heights of the first item of the line, in x order.
// - Each page has a character grid. The character width is the median width of one character of the text items of the
//   page. The column of an item is round((x - left) / width), where left is the x of the leftmost item of the page. So a
//   line in a right column stays indented, and a box stands under the column of its header.
// - Each item starts at its column, after spaces. An item that touches the item before it, at under 0.15 text heights,
//   joins it with no space, as inside a word that pdf.js gives as two items. An item that overlaps the item before it,
//   or whose column the item before it already fills, gets one space.
// - The column is at most 300, so that a page with a wide layout or a tiny character width cannot make a long line.
// - Each tick box glyph is "[x]" or "[ ]" where it stands, from the glyph map (pdf-glyphs.ts).
//
// A page is not read when it has no text layer, a box-like glyph that the map does not know, text that is rotated,
// skewed, upside down, or mirrored, or a line of tick boxes with no text. Reading order needs upright text. A box on its
// own line can belong to the line above or the line below, and code never moves it. A page not read has its marker, a
// "(Not read. ...)" line, and an UnreadPage entry. The vision fallback (Task 18c) takes that list.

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
};

export type PdfPageText = { page: number; items: readonly PdfTextItem[] };

export type UnreadReason = "no-text" | "unknown-glyph" | "rotated-text" | "box-own-line";

// A page that code could not read, with a fixed reason. The detail names a code point and a safe font name at most.
export type UnreadPage = { page: number; reason: UnreadReason; detail: string };

export type PdfLayout = { text: string; unread: UnreadPage[] };

export const UNREAD_TEXT = {
  noText: "The page has no text layer.",
  unknownGlyph: (codePoint: string, font: string | null) =>
    `The page has a box glyph that Assist does not know: ${codePoint} in ${font ?? "a font with no name"}.`,
  rotatedText: "The page has rotated or skewed text.",
  boxOwnLine: "The page has a tick box on a line with no text.",
} as const;

// One item of a line, with its text as the transcript writes it. chars is the count of characters of the item in the
// PDF, for the character width. box is true for an item that is one tick box.
type Cell = { text: string; x: number; right: number; y: number; h: number; chars: number; box: boolean };

type PageRead = { ok: true; lines: string[] } | { ok: false; unread: UnreadPage };

// Items on one line are within this many text heights of the first item of the line.
const SAME_LINE = 0.3;
// An item at under this many text heights from the item before it touches it.
const WORD_GAP = 0.15;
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

// True for text that is not upright: rotated, skewed, upside down, or mirrored.
function notUpright(item: PdfTextItem): boolean {
  const transform = item.transform;
  if (transform === undefined) return false;
  const [a = 1, b = 0, c = 0, d = 1] = transform;
  return b !== 0 || c !== 0 || a <= 0 || d <= 0;
}

function unread(page: number, reason: UnreadReason, detail: string): PageRead {
  return { ok: false, unread: { page, reason, detail } };
}

// The cells of the page, with each known box glyph written in place.
function cellsOf(page: PdfPageText): { ok: true; cells: Cell[] } | { ok: false; read: PageRead } {
  const cells: Cell[] = [];
  for (const item of page.items) {
    const trimmed = item.text.trim();
    if (trimmed === "") continue;
    if (notUpright(item)) return { ok: false, read: unread(page.page, "rotated-text", UNREAD_TEXT.rotatedText) };
    let text = "";
    let boxes = 0;
    for (const char of item.text) {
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
    cells.push({ text: text.replace(/\s+/gu, " "), x: item.x, right: item.x + item.width, y: item.y, h: heightOf(item), chars, box });
  }
  return { ok: true, cells };
}

// The lines of the page, top first, each with its cells from left to right.
function linesOf(cells: readonly Cell[]): Cell[][] {
  const sorted = [...cells].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { anchor: Cell; cells: Cell[] }[] = [];
  for (const cell of sorted) {
    const line = lines[lines.length - 1];
    if (line !== undefined && Math.abs(line.anchor.y - cell.y) <= SAME_LINE * Math.max(line.anchor.h, cell.h)) line.cells.push(cell);
    else lines.push({ anchor: cell, cells: [cell] });
  }
  return lines.map((line) => [...line.cells].sort((a, b) => a.x - b.x));
}

// The median width of one character of the text items of the page. Boxes do not count, because "[x]" is not their
// width in the PDF.
function charWidthOf(cells: readonly Cell[]): number {
  const widths = cells
    .filter((cell) => !cell.box && cell.chars > 0 && cell.right > cell.x)
    .map((cell) => (cell.right - cell.x) / cell.chars)
    .sort((a, b) => a - b);
  if (widths.length === 0) return DEFAULT_CHAR_WIDTH;
  const middle = Math.floor(widths.length / 2);
  const median = widths.length % 2 === 1 ? widths[middle] : ((widths[middle - 1] ?? 0) + (widths[middle] ?? 0)) / 2;
  return median !== undefined && median > 0 ? median : DEFAULT_CHAR_WIDTH;
}

// The text of one line in layout mode.
function lineText(cells: readonly Cell[], left: number, charWidth: number): string {
  let text = "";
  let previous: Cell | undefined;
  for (const cell of cells) {
    const column = Math.min(MAX_COLUMN, Math.max(0, Math.round((cell.x - left) / charWidth)));
    const own = previous === undefined ? cell.text.trimStart() : cell.text;
    if (previous === undefined) text = " ".repeat(column) + own;
    else {
      const gap = cell.x - previous.right;
      const touch = WORD_GAP * Math.max(previous.h, cell.h);
      if (Math.abs(gap) <= touch) text += own;
      else if (gap > touch && column > text.length) text += " ".repeat(column - text.length) + own;
      else text += /\s$/u.test(text) || /^\s/u.test(own) ? own : ` ${own}`;
    }
    previous = cell;
  }
  return text.trimEnd();
}

function readPage(page: PdfPageText): PageRead {
  const read = cellsOf(page);
  if (!read.ok) return read.read;
  const { cells } = read;
  if (cells.length === 0) return unread(page.page, "no-text", UNREAD_TEXT.noText);
  const lines = linesOf(cells);
  if (lines.some((line) => line.every((cell) => cell.box))) return unread(page.page, "box-own-line", UNREAD_TEXT.boxOwnLine);
  const left = Math.min(...cells.map((cell) => cell.x));
  const charWidth = charWidthOf(cells);
  return { ok: true, lines: lines.map((line) => lineText(line, left, charWidth)) };
}

// The transcript of the pages, in page order, and the pages that code could not read.
export function layoutPdf(pages: readonly PdfPageText[]): PdfLayout {
  const notRead: UnreadPage[] = [];
  const blocks: string[] = [];
  for (const page of pages) {
    const read = readPage(page);
    if (read.ok) blocks.push([`Page ${page.page}`, ...read.lines].join("\n"));
    else {
      notRead.push(read.unread);
      blocks.push(`Page ${page.page}\n(Not read. ${read.unread.detail})`);
    }
  }
  return { text: blocks.join("\n\n"), unread: notRead };
}
