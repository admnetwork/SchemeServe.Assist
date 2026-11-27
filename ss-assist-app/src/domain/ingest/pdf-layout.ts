import { boxGlyph, codePointName, safeFontName, type TickState } from "./pdf-glyphs";

// The text of a PDF as a transcript of its pages (slice 5 Task 18b). Nic decided on 2026-11-27, after two reviews of the
// layout rules: code writes what is on the page and makes no claim about it. It does not decide what is a label, a
// value, a pair, a header, a heading, or a table, and it attaches a tick box to nothing. The model reads the transcript.
//
// The transcript of a page:
// - A "Page N" marker line, then the lines of the page in reading order, top to bottom. A blank line between pages.
// - A line is the items whose baselines are within 0.3 text heights of the first item of the line, in x order.
// - The join rule inside a line: a gap wider than one text height gives " | ". A smaller gap gives one space, or no
//   space when the gap is under 0.15 text heights, as inside a word that pdf.js gives as two items. A box glyph follows
//   the same rule as text. The text height of a gap is the larger height of the two items.
// - A line that starts more than two text heights right of the leftmost item of the page starts with "| ", so that an
//   indented value or a column of boxes shows as one.
// - Each tick box glyph is "[x]" or "[ ]" where it stands, from the glyph map (pdf-glyphs.ts).
//
// A page is not read for three reasons only: it has no text layer, it has a box-like glyph that the map does not know,
// or it has rotated or skewed text. The order of rotated text is not a reading order. A page not read has its marker,
// a "(Not read. ...)" line, and an UnreadPage entry. The vision fallback (Task 18c) takes that list.

export type PdfTextItem = {
  text: string;
  // The origin of the item, in PDF units, with y up from the bottom of the page.
  x: number;
  y: number;
  width: number;
  height: number;
  // The PDF name of the font, such as "FAAADJ+Wingdings-Regular", or "" when pdf.js gives no name.
  font: string;
  // The text matrix of pdf.js [a, b, c, d, e, f]. b or c not 0 is rotated or skewed text.
  transform?: readonly number[];
};

export type PdfPageText = { page: number; items: readonly PdfTextItem[] };

export type UnreadReason = "no-text" | "unknown-glyph" | "rotated-text";

// A page that code could not read, with a fixed reason. The detail names a code point and a safe font name at most.
export type UnreadPage = { page: number; reason: UnreadReason; detail: string };

export type PdfLayout = { text: string; unread: UnreadPage[] };

export const UNREAD_TEXT = {
  noText: "The page has no text layer.",
  unknownGlyph: (codePoint: string, font: string | null) =>
    `The page has a box glyph that Assist does not know: ${codePoint} in ${font ?? "a font with no name"}.`,
  rotatedText: "The page has rotated or skewed text.",
} as const;

// One item of a line, with its text as the transcript writes it.
type Cell = { text: string; x: number; right: number; y: number; h: number };

type PageRead = { ok: true; lines: string[] } | { ok: false; unread: UnreadPage };

// Items on one line are within this many text heights of the first item of the line.
const SAME_LINE = 0.3;
// A gap wider than this many text heights gives " | ".
const COLUMN_GAP = 1;
// A gap under this many text heights gives no space.
const WORD_GAP = 0.15;
// A line that starts more than this many text heights right of the leftmost item starts with "| ".
const INDENT = 2;

function tickMark(state: TickState): string {
  return state === "ticked" ? "[x]" : "[ ]";
}

function heightOf(item: PdfTextItem): number {
  return item.height > 0 ? item.height : 10;
}

function rotated(item: PdfTextItem): boolean {
  const transform = item.transform;
  if (transform === undefined) return false;
  return (transform[1] ?? 0) !== 0 || (transform[2] ?? 0) !== 0;
}

function unread(page: number, reason: UnreadReason, detail: string): PageRead {
  return { ok: false, unread: { page, reason, detail } };
}

// The cells of the page, with each known box glyph written in place.
function cellsOf(page: PdfPageText): { ok: true; cells: Cell[] } | { ok: false; read: PageRead } {
  const cells: Cell[] = [];
  for (const item of page.items) {
    if (item.text.trim() === "") continue;
    if (rotated(item)) return { ok: false, read: unread(page.page, "rotated-text", UNREAD_TEXT.rotatedText) };
    let text = "";
    for (const char of item.text) {
      const glyph = boxGlyph(item.font, char);
      if (glyph === "unknown") {
        return { ok: false, read: unread(page.page, "unknown-glyph", UNREAD_TEXT.unknownGlyph(codePointName(char), safeFontName(item.font))) };
      }
      text += glyph === "ticked" || glyph === "empty" ? tickMark(glyph) : char;
    }
    cells.push({ text: text.replace(/\s+/gu, " "), x: item.x, right: item.x + item.width, y: item.y, h: heightOf(item) });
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

// The text of one line, by the join rule.
function lineText(cells: readonly Cell[], margin: number): string {
  let text = "";
  let previous: Cell | undefined;
  for (const cell of cells) {
    const own = previous === undefined ? cell.text.trimStart() : cell.text;
    if (previous === undefined) {
      text = cell.x - margin > INDENT * cell.h ? `| ${own}` : own;
    } else {
      const gap = cell.x - previous.right;
      const h = Math.max(previous.h, cell.h);
      if (gap > COLUMN_GAP * h) text = `${text.trimEnd()} | ${own.trimStart()}`;
      else if (gap > WORD_GAP * h && !/\s$/u.test(text) && !/^\s/u.test(own)) text += ` ${own}`;
      else text += own;
    }
    previous = cell;
  }
  return text.trim();
}

function readPage(page: PdfPageText): PageRead {
  const read = cellsOf(page);
  if (!read.ok) return read.read;
  const { cells } = read;
  if (cells.length === 0) return unread(page.page, "no-text", UNREAD_TEXT.noText);
  const margin = Math.min(...cells.map((cell) => cell.x));
  return { ok: true, lines: linesOf(cells).map((line) => lineText(line, margin)) };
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
