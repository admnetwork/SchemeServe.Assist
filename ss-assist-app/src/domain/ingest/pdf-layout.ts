import { baseFontName, boxGlyph, codePointName, type TickState } from "./pdf-glyphs";

// The text of a PDF from the positions of its text items (slice 5 Task 18b, Nic 2026-11-27). pdf.js gives each item
// with its position, its size, and its font. Code then rebuilds the page as a reader sees it:
// - "Label: value" for each bold label at the left and the value block that overlaps it vertically
// - "## Heading" for a section heading or a subtitle, and for a label with no value
// - "Label:", then one "[x] Option" or "[ ] Option" line for each option of a tick list
// - one line per table row, with the cells separated by " | ", after a header row
// - a "Page N" marker line before each page
// A tick list at the top of a page, with no label beside it, joins the label of the tick list at the end of the page
// before. Plain lines, such as a page header or a footer, do not stop the join. A page that code cannot read is not read: it has a marker, a "(Not read. ...)" line, and an UnreadPage entry
// with the reason. The vision fallback (Task 18c) takes that list. Code never guesses a tick.
//
// The spike of 2026-11-27 measured the layout of a real presentation: labels in bold at x 42.5, values at x 198.9 or
// 303, a "Yes" column header over the boxes at x 522, 10 or 8 point body text, and 14 or 16 point headings. The rules
// below use sizes relative to the text height, so a page at another scale reads the same.

export type PdfTextItem = {
  text: string;
  // The origin of the item, in PDF units, with y up from the bottom of the page.
  x: number;
  y: number;
  width: number;
  height: number;
  // The PDF name of the font, such as "FAAADJ+Wingdings-Regular".
  font: string;
};

export type PdfPageText = { page: number; items: readonly PdfTextItem[] };

export type UnreadReason = "no-text" | "unknown-glyph" | "box-without-option" | "boxes-on-one-option";

// A page that code could not read, with a fixed reason. The detail names a code point and a font at most, never text.
export type UnreadPage = { page: number; reason: UnreadReason; detail: string };

export type PdfLayout = { text: string; unread: UnreadPage[] };

export const UNREAD_TEXT = {
  noText: "The page has no text layer.",
  unknownGlyph: (codePoint: string, font: string) => `The page has a box glyph that Assist does not know: ${codePoint} in ${font}.`,
  boxWithoutOption: "The page has a tick box that is beside no option.",
  boxesOnOneOption: "The page has more than one tick box beside one option.",
} as const;

type Run = { text: string; x: number; right: number; y: number; h: number; bold: boolean };
type Box = { x: number; y: number; state: TickState };
type Line = { y: number; runs: Run[] };

// A block of value runs: one value or one option, over one line or more.
type Block = { runs: Run[]; top: number; bottom: number; h: number; box: Box | null };

// A value unit: one text value, or the options of one tick list.
type Unit = { kind: "text"; blocks: Block[] } | { kind: "ticks"; blocks: Block[] };

type Entry =
  // plain is true for a line of plain text, such as a paragraph, a footer, or a value with no label.
  | { kind: "lines"; top: number; x: number; lines: string[]; plain: boolean }
  | { kind: "label"; top: number; x: number; label: string; units: Unit[] }
  | { kind: "orphan-ticks"; top: number; x: number; unit: Unit };

type PageRead = { ok: true; entries: Entry[] } | { ok: false; unread: UnreadPage };

const SAME_LINE = 2;
// Lines of one block are at most this many text heights apart.
const WRAP = 1.4;
const BOLD = /bold|black|heavy|semibold|demi/i;
const NUMERIC = /^[-–—£$€%().,\d\s]+$/;

function isBold(font: string): boolean {
  return BOLD.test(baseFontName(font));
}

function tickMark(state: TickState): string {
  return state === "ticked" ? "[x]" : "[ ]";
}

function unreadPage(page: number, reason: UnreadReason, detail: string): PageRead {
  return { ok: false, unread: { page, reason, detail } };
}

// The text items as runs and boxes. An item that is one known box glyph is a box. A known box glyph inside a longer
// text is written in place. A box-like glyph that the map does not know makes the page unread.
function itemsOf(page: PdfPageText): { ok: true; texts: PdfTextItem[]; boxes: Box[] } | { ok: false; read: PageRead } {
  const texts: PdfTextItem[] = [];
  const boxes: Box[] = [];
  for (const item of page.items) {
    const trimmed = item.text.trim();
    if (trimmed === "") continue;
    let text = "";
    for (const char of item.text) {
      const glyph = boxGlyph(item.font, char);
      if (glyph === "unknown") return { ok: false, read: unreadPage(page.page, "unknown-glyph", UNREAD_TEXT.unknownGlyph(codePointName(char), baseFontName(item.font))) };
      text += glyph === null ? char : tickMark(glyph);
    }
    const alone = [...trimmed].length === 1 ? boxGlyph(item.font, trimmed) : null;
    if (alone === "ticked" || alone === "empty") boxes.push({ x: item.x, y: item.y, state: alone });
    else texts.push({ ...item, text });
  }
  return { ok: true, texts, boxes };
}

// The lines of the page, top first, each with its runs from left to right. Items of one run are close and of one weight.
function linesOf(items: readonly PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last !== undefined && Math.abs(last.y - item.y) <= SAME_LINE) last.items.push(item);
    else groups.push({ y: item.y, items: [item] });
  }
  return groups.map((group) => {
    const runs: Run[] = [];
    for (const item of [...group.items].sort((a, b) => a.x - b.x)) {
      const h = item.height > 0 ? item.height : 10;
      const bold = isBold(item.font);
      const run = runs[runs.length - 1];
      const gap = run === undefined ? 0 : item.x - run.right;
      if (run === undefined || gap > 0.9 * h || (bold !== run.bold && gap > 1)) {
        runs.push({ text: item.text, x: item.x, right: item.x + item.width, y: group.y, h, bold });
        continue;
      }
      const space = gap > 0.15 * h && !/\s$/u.test(run.text) && !/^\s/u.test(item.text) ? " " : "";
      run.text += space + item.text;
      run.right = Math.max(run.right, item.x + item.width);
      run.h = Math.max(run.h, h);
    }
    for (const run of runs) run.text = run.text.replace(/\s+/gu, " ").trim();
    return { y: group.y, runs: runs.filter((run) => run.text !== "") };
  });
}

// The body text height: the height of the most characters.
function bodyHeight(lines: readonly Line[]): number {
  const counts = new Map<number, number>();
  for (const run of lines.flatMap((line) => line.runs)) counts.set(Math.round(run.h), (counts.get(Math.round(run.h)) ?? 0) + run.text.length);
  let best = 10;
  let most = -1;
  for (const [height, count] of counts) if (count > most || (count === most && height < best)) [best, most] = [height, count];
  return best;
}

// The lines of a block of a cell, a value, or a label: a comma between parts that start with a capital or a digit, as
// in an address, and a space in a wrapped sentence.
function joined(texts: readonly string[], wrap: "address" | "sentence"): string {
  let out = "";
  for (const text of texts) {
    if (out === "") out = text;
    else if (wrap === "sentence" || /[,;:/\-–]$/.test(out) || /^[a-z(]/.test(text)) out += ` ${text}`;
    else out += `, ${text}`;
  }
  return out;
}

type Table = { top: number; lines: string[]; used: Set<Line> };

// A table: a header of three or more bold runs on one line (wrapped header cells add lines above and under it), then
// the body lines down to a heading or a gap of three text heights. Each header cell is a column. A number goes to the
// column whose right edge is nearest to its own. A text goes to the last column that starts at or before it. The
// lines of a cell join, and a row is the cells whose blocks have one centre.
function tableAt(lines: readonly Line[], start: number, body: number): Table | null {
  const isHeader = (line: Line | undefined) => line !== undefined && line.runs.length > 0 && line.runs.every((run) => run.bold && run.h < body + 1.5);
  const first = lines[start]!;
  if (first.runs.length < 3 || !isHeader(first)) return null;
  let top = start;
  while (isHeader(lines[top - 1]) && lines[top - 1]!.y - lines[top]!.y <= WRAP * body) top -= 1;
  let bottom = start;
  while (isHeader(lines[bottom + 1]) && lines[bottom]!.y - lines[bottom + 1]!.y <= WRAP * body) bottom += 1;

  type Column = { x: number; right: number; runs: Run[] };
  const columns: Column[] = [];
  for (const run of lines.slice(top, bottom + 1).flatMap((line) => line.runs).sort((a, b) => a.x - b.x)) {
    const column = columns.find((entry) => run.x <= entry.right && run.right >= entry.x);
    if (column === undefined) columns.push({ x: run.x, right: run.right, runs: [run] });
    else {
      column.x = Math.min(column.x, run.x);
      column.right = Math.max(column.right, run.right);
      column.runs.push(run);
    }
  }
  if (columns.length < 3) return null;

  const bodyLines: Line[] = [];
  let previous = lines[bottom]!.y;
  for (let index = bottom + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (previous - line.y > 3 * body || line.runs.some((run) => run.h >= body + 1.5)) break;
    bodyLines.push(line);
    previous = line.y;
  }
  if (bodyLines.length === 0) return null;

  const columnOf = (run: Run): number => {
    if (NUMERIC.test(run.text)) {
      let best = 0;
      columns.forEach((column, index) => {
        if (Math.abs(column.right - run.right) < Math.abs(columns[best]!.right - run.right)) best = index;
      });
      return best;
    }
    let best = 0;
    columns.forEach((column, index) => {
      if (column.x <= run.x + 3) best = index;
    });
    return best;
  };
  const cells: { column: number; center: number; text: string }[] = [];
  const byColumn = new Map<number, Run[]>();
  for (const run of bodyLines.flatMap((line) => line.runs)) {
    const index = columnOf(run);
    byColumn.set(index, [...(byColumn.get(index) ?? []), run]);
  }
  for (const [column, runs] of byColumn) {
    let block: Run[] = [];
    const close = () => {
      if (block.length > 0) cells.push({ column, center: (block[0]!.y + block[block.length - 1]!.y) / 2, text: joined(block.map((run) => run.text), "sentence") });
      block = [];
    };
    for (const run of [...runs].sort((a, b) => b.y - a.y)) {
      const last = block[block.length - 1];
      if (last !== undefined && last.y - run.y > WRAP * body) close();
      block.push(run);
    }
    close();
  }
  const rows: { center: number; cells: string[] }[] = [];
  for (const cell of cells.sort((a, b) => b.center - a.center)) {
    let row = rows.find((entry) => Math.abs(entry.center - cell.center) <= 0.6 * body);
    if (row === undefined) {
      row = { center: cell.center, cells: columns.map(() => "") };
      rows.push(row);
    }
    row.cells[cell.column] = row.cells[cell.column] === "" ? cell.text : `${row.cells[cell.column]} ${cell.text}`;
  }
  rows.sort((a, b) => b.center - a.center);
  const header = columns.map((column) => joined([...column.runs].sort((a, b) => b.y - a.y).map((run) => run.text), "sentence"));
  return {
    top: lines[top]!.y + body,
    lines: [header.join(" | "), ...rows.map((row) => row.cells.join(" | "))],
    used: new Set([...lines.slice(top, bottom + 1), ...bodyLines]),
  };
}

function readPage(page: PdfPageText): PageRead {
  const items = itemsOf(page);
  if (!items.ok) return items.read;
  const { texts, boxes } = items;
  if (texts.length === 0 && boxes.length === 0) return unreadPage(page.page, "no-text", UNREAD_TEXT.noText);
  const lines = linesOf(texts);
  const body = bodyHeight(lines);
  const entries: Entry[] = [];

  // Tables first.
  const used = new Set<Line>();
  for (let index = 0; index < lines.length; index += 1) {
    if (used.has(lines[index]!)) continue;
    const table = tableAt(lines, index, body);
    if (table === null) continue;
    for (const line of table.used) used.add(line);
    entries.push({ kind: "lines", top: table.top, x: 0, lines: table.lines, plain: false });
  }
  const runs = lines.filter((line) => !used.has(line)).flatMap((line) => line.runs);

  // A short bold run over a column of boxes is a column header, such as "Yes". It is not text of the page.
  const columnHeaders = runs.filter(
    (run) => run.bold && run.text.length <= 12 && boxes.some((box) => Math.abs(box.x - run.x) <= 15 && run.y - box.y > 0 && run.y - box.y <= 4.5 * body),
  );
  const rest = runs.filter((run) => !columnHeaders.includes(run));
  const big = (run: Run) => run.h >= body + 1.5;
  const onLine = (list: readonly Run[], y: number) => list.some((run) => Math.abs(run.y - y) <= SAME_LINE);
  const boxBeside = (y: number) => boxes.some((box) => Math.abs(box.y - y) <= 0.6 * body);

  // The value column: the leftmost value that is on a line with a label at its left, or on a line with a box.
  const starts: number[] = [];
  for (const run of rest) {
    if (run.bold || big(run)) continue;
    const label = rest.some((other) => other.bold && !big(other) && Math.abs(other.y - run.y) <= SAME_LINE && other.right < run.x);
    if (label || boxBeside(run.y)) starts.push(run.x);
  }
  const valueX = starts.length === 0 ? Infinity : Math.min(...starts) - 2;

  const labels: Run[] = [];
  const values: Run[] = [];
  const plain: Run[] = [];
  // A heading has a letter. A big page number is plain text.
  for (const run of rest) {
    if (big(run) && (run.bold || run.x < valueX) && /\p{L}/u.test(run.text)) entries.push({ kind: "lines", top: run.y + run.h, x: run.x, lines: [`## ${run.text}`], plain: false });
    else if (run.x >= valueX) values.push(run);
    else if (run.bold) labels.push(run);
    else plain.push(run);
  }

  // Label blocks: wrapped lines of one label. Two lines that each have a value on their own line are two labels.
  const labelBlocks: Run[][] = [];
  for (const run of [...labels].sort((a, b) => b.y - a.y)) {
    const block = labelBlocks[labelBlocks.length - 1];
    const last = block?.[block.length - 1];
    const twoPairs = block !== undefined && block.some((line) => onLine(values, line.y)) && onLine(values, run.y);
    if (block !== undefined && last !== undefined && last.y - run.y <= WRAP * body && Math.abs(last.x - run.x) <= 5 && !twoPairs) block.push(run);
    else labelBlocks.push([run]);
  }

  // Value blocks: wrapped lines of one value or one option. A column header between two lines splits them.
  const blocks: Block[] = [];
  const headerBetween = (upper: number, lower: number) => columnHeaders.some((run) => run.y < upper && run.y > lower);
  for (const run of [...values].sort((a, b) => b.y - a.y)) {
    const block = blocks[blocks.length - 1];
    const last = block?.runs[block.runs.length - 1];
    const twoPairs = block !== undefined && block.runs.some((line) => onLine(labels, line.y)) && onLine(labels, run.y);
    const twoOptions = block !== undefined && block.runs.some((line) => boxBeside(line.y)) && boxBeside(run.y);
    if (
      block !== undefined &&
      last !== undefined &&
      last.y - run.y <= WRAP * body &&
      Math.abs(last.x - run.x) <= 5 &&
      !twoPairs &&
      !twoOptions &&
      !headerBetween(last.y, run.y)
    ) {
      block.runs.push(run);
      block.bottom = run.y;
    } else blocks.push({ runs: [run], top: run.y, bottom: run.y, h: run.h, box: null });
  }

  // Each box goes to the value block whose centre is nearest, within 0.6 text heights.
  for (const box of boxes) {
    let best: Block | null = null;
    for (const block of blocks) {
      const distance = Math.abs((block.top + block.bottom) / 2 - box.y);
      if (distance <= 0.6 * body && (best === null || distance < Math.abs((best.top + best.bottom) / 2 - box.y))) best = block;
    }
    if (best === null) return unreadPage(page.page, "box-without-option", UNREAD_TEXT.boxWithoutOption);
    if (best.box !== null) return unreadPage(page.page, "boxes-on-one-option", UNREAD_TEXT.boxesOnOneOption);
    best.box = box;
  }

  // Units: each text block alone, and the options of a tick list together.
  const units: Unit[] = [];
  for (const block of blocks) {
    const unit = units[units.length - 1];
    const lastBlock = unit?.blocks[unit.blocks.length - 1];
    if (
      block.box !== null &&
      unit?.kind === "ticks" &&
      lastBlock !== undefined &&
      lastBlock.bottom - block.top <= 2.8 * body &&
      !headerBetween(lastBlock.bottom, block.top)
    ) {
      unit.blocks.push(block);
    } else units.push({ kind: block.box === null ? "text" : "ticks", blocks: [block] });
  }

  // Each unit goes to the label block that overlaps it most. The span of a line is from 0.3 heights under its
  // baseline to 0.8 heights over it.
  const span = (top: number, bottom: number): [number, number] => [bottom - 0.3 * body, top + 0.8 * body];
  const labelEntries = labelBlocks.map((block) => ({
    kind: "label" as const,
    top: block[0]!.y + 0.8 * body,
    x: block[0]!.x,
    label: joined(block.map((run) => run.text), "sentence"),
    units: [] as Unit[],
    span: span(block[0]!.y, block[block.length - 1]!.y),
  }));
  for (const unit of units) {
    const [low, high] = span(unit.blocks[0]!.top, unit.blocks[unit.blocks.length - 1]!.bottom);
    let best: (typeof labelEntries)[number] | null = null;
    let most = 0;
    for (const entry of labelEntries) {
      const overlap = Math.min(high, entry.span[1]) - Math.max(low, entry.span[0]);
      if (overlap > most) [best, most] = [entry, overlap];
    }
    if (best !== null) {
      best.units.push(unit);
      best.top = Math.max(best.top, high);
    } else if (unit.kind === "ticks") entries.push({ kind: "orphan-ticks", top: high, x: unit.blocks[0]!.runs[0]!.x, unit });
    else entries.push({ kind: "lines", top: high, x: unit.blocks[0]!.runs[0]!.x, lines: [valueText(unit)], plain: true });
  }
  for (const { span: _span, ...entry } of labelEntries) entries.push(entry);

  // Plain text: each line of runs that are not labels, values, or headings, such as a paragraph or a bullet.
  const plainLines = new Map<number, Run[]>();
  for (const run of plain) {
    const key = [...plainLines.keys()].find((y) => Math.abs(y - run.y) <= SAME_LINE) ?? run.y;
    plainLines.set(key, [...(plainLines.get(key) ?? []), run]);
  }
  for (const [y, line] of plainLines) {
    const sorted = line.sort((a, b) => a.x - b.x);
    let text = "";
    sorted.forEach((run, index) => {
      if (index === 0) text = run.text;
      else text += run.x - sorted[index - 1]!.right < 3 * body ? ` ${run.text}` : ` | ${run.text}`;
    });
    entries.push({ kind: "lines", top: y + 0.8 * body, x: sorted[0]!.x, lines: [text], plain: true });
  }

  entries.sort((a, b) => b.top - a.top || a.x - b.x);
  return { ok: true, entries };
}

function valueText(unit: Unit): string {
  return unit.blocks.map((block) => joined(block.runs.map((run) => run.text), "address")).join(" ");
}

function optionLines(unit: Unit): string[] {
  return unit.blocks.map((block) => `${tickMark(block.box!.state)} ${joined(block.runs.map((run) => run.text), "sentence")}`);
}

function entryLines(entry: Entry): string[] {
  if (entry.kind === "lines") return entry.lines;
  if (entry.kind === "orphan-ticks") return optionLines(entry.unit);
  const texts = entry.units.filter((unit) => unit.kind === "text").map(valueText);
  const ticks = entry.units.filter((unit) => unit.kind === "ticks").flatMap(optionLines);
  if (texts.length === 0 && ticks.length === 0) return [`## ${entry.label}`];
  const head = /[:?]$/.test(entry.label) ? entry.label : `${entry.label}:`;
  return [texts.length === 0 ? head : `${head} ${texts.join(" ")}`, ...ticks];
}

function isPlain(entry: Entry): boolean {
  return entry.kind === "lines" && entry.plain;
}

// The text of the pages, in page order, and the pages that code could not read.
export function layoutPdf(pages: readonly PdfPageText[]): PdfLayout {
  const unread: UnreadPage[] = [];
  const read: { page: number; entries: Entry[] | null; detail?: string }[] = [];
  for (const page of pages) {
    const result = readPage(page);
    if (!result.ok) {
      unread.push(result.unread);
      read.push({ page: page.page, entries: null, detail: result.unread.detail });
      continue;
    }
    // A tick list at the top of the page, with no label, joins the tick list of the label at the end of the page before.
    // Plain lines before the tick list, or after the label, do not count.
    const previous = read[read.length - 1]?.entries ?? [];
    const firstAt = result.entries.findIndex((entry) => !isPlain(entry));
    const first = result.entries[firstAt];
    const end = [...previous].reverse().find((entry) => !isPlain(entry));
    if (first?.kind === "orphan-ticks" && end?.kind === "label" && end.units[end.units.length - 1]?.kind === "ticks") {
      end.units[end.units.length - 1]!.blocks.push(...first.unit.blocks);
      result.entries.splice(firstAt, 1);
    }
    read.push({ page: page.page, entries: result.entries });
  }
  const text = read
    .map(({ page, entries, detail }) => [`Page ${page}`, ...(entries === null ? [`(Not read. ${detail})`] : entries.flatMap(entryLines))].join("\n"))
    .join("\n\n");
  return { text, unread };
}
