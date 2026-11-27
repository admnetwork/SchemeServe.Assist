import { baseFontName, boxGlyph, codePointName, safeFontName, type TickState } from "./pdf-glyphs";

// The text of a PDF from the positions of its text items (slice 5 Task 18b, Nic 2026-11-27). pdf.js gives each item
// with its position, its size, and its font. Code then rebuilds the page as a reader sees it:
// - "Label: value" for each bold label and the value block that overlaps it vertically, at its right
// - "## Heading" for a section heading or a subtitle, and for a label with no value
// - "Label:", then one "[x] Option" or "[ ] Option" line for each option of a tick list
// - "Label: [x] Yes [ ] No" for a row of boxes under column headers, or for boxes inline before their words
// - one line per table row, with the cells separated by " | ", after a header row
// - a "Page N" marker line before each page
//
// A box gives its tick to one option only (review of 2026-11-27):
// - to the column header over it, when its centre lines up with the header. A single column, such as "Yes", ticks the
//   option on the box's line at the left. Two or more columns, such as "Yes" and "No", give the row one answer.
// - else to the text that starts right after it on its line ("box Yes box No").
// When no option or more than one can take a box, the page is not read. Code never guesses a tick.
//
// A tick list at the top of a page, with no label beside it, joins the label of the tick list at the end of the page
// before. Plain lines, such as a page header or a footer, do not stop the join. The column headers of the page before
// also apply to the boxes at the top of the page, over the first header of the page.
// A page that code cannot read is not read: it has a marker, a "(Not read. ...)" line, and an UnreadPage entry with the
// reason. The vision fallback (Task 18c) takes that list.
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
  // The PDF name of the font, such as "FAAADJ+Wingdings-Regular", or "" when pdf.js gives no name.
  font: string;
};

export type PdfPageText = { page: number; items: readonly PdfTextItem[] };

export type UnreadReason =
  | "no-text"
  | "unknown-glyph"
  | "box-without-option"
  | "box-without-header"
  | "box-ambiguous"
  | "boxes-on-one-option"
  | "two-ticks-in-row"
  | "no-tick-in-row";

// A page that code could not read, with a fixed reason. The detail names a code point and a safe font name at most.
export type UnreadPage = { page: number; reason: UnreadReason; detail: string };

export type PdfLayout = { text: string; unread: UnreadPage[] };

export const UNREAD_TEXT = {
  noText: "The page has no text layer.",
  unknownGlyph: (codePoint: string, font: string | null) =>
    `The page has a box glyph that Assist does not know: ${codePoint} in ${font ?? "a font with no name"}.`,
  boxWithoutOption: "The page has a tick box that is beside no option.",
  boxWithoutHeader: "The page has a tick box that lines up with no column header over it.",
  boxAmbiguous: "The page has a tick box that more than one option can take.",
  boxesOnOneOption: "The page has more than one tick box beside one option.",
  twoTicksInRow: "The page has a row of boxes under column headers with more than one tick.",
  noTickInRow: "The page has a row of boxes under column headers with no tick.",
} as const;

const DETAIL: Record<Exclude<UnreadReason, "unknown-glyph">, string> = {
  "no-text": UNREAD_TEXT.noText,
  "box-without-option": UNREAD_TEXT.boxWithoutOption,
  "box-without-header": UNREAD_TEXT.boxWithoutHeader,
  "box-ambiguous": UNREAD_TEXT.boxAmbiguous,
  "boxes-on-one-option": UNREAD_TEXT.boxesOnOneOption,
  "two-ticks-in-row": UNREAD_TEXT.twoTicksInRow,
  "no-tick-in-row": UNREAD_TEXT.noTickInRow,
};

// A run of text on one line. mark is the state of an inline box right before the run. x is the start of the text.
type Run = { text: string; x: number; right: number; y: number; h: number; bold: boolean; mark: TickState | null; markX: number };
type Box = { x: number; y: number; width: number; state: TickState };
// A square bullet that stands alone, with its character and font for a reason.
type Bullet = { x: number; y: number; width: number; char: string; font: string };
type Line = { y: number; runs: Run[] };

// A column header over a column of boxes, and the headers of one line.
type Header = { text: string; center: number; half: number };
type HeaderSet = { y: number; headers: Header[] };

// A block of value runs: one value or one option, over one line or more. option is the tick of an option. inline is
// true when an inline box gave it. choice is the answer of a row of boxes under two or more column headers.
// x is the start of the block, at the box of an inline option. textX is the start of its text. ys are its lines.
type Block = {
  texts: string[];
  x: number;
  textX: number;
  right: number;
  top: number;
  bottom: number;
  ys: number[];
  option: TickState | null;
  inline: boolean;
  choice: string | null;
};

// A value unit: one text value, or the options of one tick list.
type Unit = { kind: "text" | "ticks"; blocks: Block[] };

type Entry =
  // plain is true for a line of plain text, such as a paragraph, a footer, or a value with no label.
  | { kind: "lines"; top: number; x: number; lines: string[]; plain: boolean }
  | { kind: "label"; top: number; x: number; label: string; units: Unit[] }
  | { kind: "orphan-ticks"; top: number; x: number; unit: Unit };

type PageRead = { ok: true; entries: Entry[]; headers: HeaderSet | null } | { ok: false; unread: UnreadPage };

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

function first<T>(list: readonly T[]): T | undefined {
  return list[0];
}

function last<T>(list: readonly T[]): T | undefined {
  return list[list.length - 1];
}

function unreadGlyph(page: number, char: string, font: string): PageRead {
  return { ok: false, unread: { page, reason: "unknown-glyph", detail: UNREAD_TEXT.unknownGlyph(codePointName(char), safeFontName(font)) } };
}

type Items = { texts: PdfTextItem[]; boxes: Box[]; bullets: Bullet[] };

// The text items, the boxes, and the square bullets. An item that is one known box glyph is a box. A known box glyph
// inside a longer text is written in place, and a word must follow it. A box-like glyph that the map does not know
// makes the page unread.
function itemsOf(page: PdfPageText): { ok: true; items: Items } | { ok: false; read: PageRead } {
  const texts: PdfTextItem[] = [];
  const boxes: Box[] = [];
  const bullets: Bullet[] = [];
  for (const item of page.items) {
    const trimmed = item.text.trim();
    if (trimmed === "") continue;
    const chars = [...item.text];
    let text = "";
    for (const [index, char] of chars.entries()) {
      const glyph = boxGlyph(item.font, char);
      if (glyph === "unknown") return { ok: false, read: unreadGlyph(page.page, char, item.font) };
      if (glyph === "ticked" || glyph === "empty") {
        const next = chars.slice(index + 1).find((rest) => !/\s/u.test(rest));
        if (chars.length > 1 && [...trimmed].length > 1 && (next === undefined || boxGlyph(item.font, next) !== null)) {
          return { ok: false, read: { ok: false, unread: { page: page.page, reason: "box-without-option", detail: UNREAD_TEXT.boxWithoutOption } } };
        }
        text += tickMark(glyph);
      } else text += char;
    }
    const alone = [...trimmed].length === 1 ? boxGlyph(item.font, trimmed) : null;
    if (alone === "ticked" || alone === "empty") boxes.push({ x: item.x, y: item.y, width: item.width, state: alone });
    else {
      if (alone === "bullet") bullets.push({ x: item.x, y: item.y, width: item.width, char: trimmed, font: item.font });
      texts.push({ ...item, text });
    }
  }
  return { ok: true, items: { texts, boxes, bullets } };
}

// The lines of the page, top first, each with its runs from left to right. Items of one run are close and of one
// weight, with no box between them.
function linesOf(items: readonly PdfTextItem[], boxes: readonly Box[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    const group = last(groups);
    if (group !== undefined && Math.abs(group.y - item.y) <= SAME_LINE) group.items.push(item);
    else groups.push({ y: item.y, items: [item] });
  }
  return groups.map((group) => {
    const runs: Run[] = [];
    for (const item of [...group.items].sort((a, b) => a.x - b.x)) {
      const h = item.height > 0 ? item.height : 10;
      const bold = isBold(item.font);
      const run = last(runs);
      const gap = run === undefined ? 0 : item.x - run.right;
      const boxBetween = run !== undefined && boxes.some((box) => Math.abs(box.y - group.y) <= 0.6 * h && box.x >= run.right - 1 && box.x < item.x);
      if (run === undefined || gap > 0.9 * h || (bold !== run.bold && gap > 1) || boxBetween) {
        runs.push({ text: item.text, x: item.x, right: item.x + item.width, y: group.y, h, bold, mark: null, markX: item.x });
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
  for (const [height, count] of counts) {
    if (count > most || (count === most && height < best)) {
      best = height;
      most = count;
    }
  }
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
type Column = { x: number; right: number; runs: Run[] };

function columnOf(columns: readonly Column[], run: Run): number {
  let best = 0;
  if (NUMERIC.test(run.text)) {
    let distance = Infinity;
    columns.forEach((column, index) => {
      if (Math.abs(column.right - run.right) < distance) {
        distance = Math.abs(column.right - run.right);
        best = index;
      }
    });
    return best;
  }
  columns.forEach((column, index) => {
    if (column.x <= run.x + 3) best = index;
  });
  return best;
}

// A table: a header of three or more bold runs on one line (wrapped header cells add lines above and under it), then
// the body lines down to a heading or a gap of three text heights. Each header cell is a column. A number goes to the
// column whose right edge is nearest to its own. A text goes to the last column that starts at or before it. The
// lines of a cell join, and a row is the cells whose blocks have one centre.
function tableAt(lines: readonly Line[], start: number, body: number): Table | null {
  const isHeader = (line: Line | undefined) => line !== undefined && line.runs.length > 0 && line.runs.every((run) => run.bold && run.h < body + 1.5);
  const gapOf = (upper: Line | undefined, lower: Line | undefined) => (upper === undefined || lower === undefined ? Infinity : upper.y - lower.y);
  const firstLine = lines[start];
  if (firstLine === undefined || firstLine.runs.length < 3 || !isHeader(firstLine)) return null;
  let top = start;
  while (isHeader(lines[top - 1]) && gapOf(lines[top - 1], lines[top]) <= WRAP * body) top -= 1;
  let bottom = start;
  while (isHeader(lines[bottom + 1]) && gapOf(lines[bottom], lines[bottom + 1]) <= WRAP * body) bottom += 1;
  const headerLines = lines.slice(top, bottom + 1);

  const columns: Column[] = [];
  for (const run of headerLines.flatMap((line) => line.runs).sort((a, b) => a.x - b.x)) {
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
  let previous = last(headerLines)?.y ?? firstLine.y;
  for (const line of lines.slice(bottom + 1)) {
    if (previous - line.y > 3 * body || line.runs.some((run) => run.h >= body + 1.5)) break;
    bodyLines.push(line);
    previous = line.y;
  }
  if (bodyLines.length === 0) return null;

  const cells: { column: number; center: number; text: string }[] = [];
  const byColumn = new Map<number, Run[]>();
  for (const run of bodyLines.flatMap((line) => line.runs)) {
    const index = columnOf(columns, run);
    byColumn.set(index, [...(byColumn.get(index) ?? []), run]);
  }
  for (const [column, runs] of byColumn) {
    let block: Run[] = [];
    const close = () => {
      const upper = first(block);
      const lower = last(block);
      if (upper !== undefined && lower !== undefined) cells.push({ column, center: (upper.y + lower.y) / 2, text: joined(block.map((run) => run.text), "sentence") });
      block = [];
    };
    for (const run of [...runs].sort((a, b) => b.y - a.y)) {
      const previousRun = last(block);
      if (previousRun !== undefined && previousRun.y - run.y > WRAP * body) close();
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
    const current = row.cells[cell.column] ?? "";
    row.cells[cell.column] = current === "" ? cell.text : `${current} ${cell.text}`;
  }
  rows.sort((a, b) => b.center - a.center);
  const header = columns.map((column) => joined([...column.runs].sort((a, b) => b.y - a.y).map((run) => run.text), "sentence"));
  return {
    top: (lines[top]?.y ?? firstLine.y) + body,
    lines: [header.join(" | "), ...rows.map((row) => row.cells.join(" | "))],
    used: new Set([...headerLines, ...bodyLines]),
  };
}

function center(x: number, width: number): number {
  return x + width / 2;
}

// The header of the set that lines up with a box or a bullet, or null.
function alignedHeader(set: HeaderSet, x: number, width: number): Header | null {
  return set.headers.find((header) => Math.abs(header.center - center(x, width)) <= Math.max(6, header.half + 2)) ?? null;
}

// The column header sets of the page: short bold runs with a box or a bullet under them that lines up, by line.
function headerSetsOf(runs: readonly Run[], marks: readonly { x: number; y: number; width: number }[], body: number): { sets: HeaderSet[]; used: Set<Run> } {
  const used = new Set<Run>();
  for (const run of runs) {
    if (!run.bold || run.text.length > 12 || run.h >= body + 1.5) continue;
    const half = (run.right - run.x) / 2;
    const middle = run.x + half;
    if (marks.some((mark) => run.y - mark.y > 0 && run.y - mark.y <= 4.5 * body && Math.abs(middle - center(mark.x, mark.width)) <= Math.max(6, half + 2))) used.add(run);
  }
  const sets: HeaderSet[] = [];
  for (const run of [...used].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const header = { text: run.text, center: (run.x + run.right) / 2, half: (run.right - run.x) / 2 };
    const set = sets.find((entry) => Math.abs(entry.y - run.y) <= SAME_LINE);
    if (set === undefined) sets.push({ y: run.y, headers: [header] });
    else set.headers.push(header);
  }
  for (const set of sets) set.headers.sort((a, b) => a.center - b.center);
  return { sets, used };
}

// The header set over a point: the nearest set above it on the page, else the last set of the page before.
function setOver(sets: readonly HeaderSet[], carried: HeaderSet | null, y: number): HeaderSet | null {
  let best: HeaderSet | null = null;
  for (const set of sets) if (set.y > y && (best === null || set.y < best.y)) best = set;
  return best ?? carried;
}

function blockCenter(block: Block): number {
  return (block.top + block.bottom) / 2;
}

// The blocks on the line of a box at y, that end at the left of x.
function blocksLeftOf(blocks: readonly Block[], x: number, y: number, body: number): Block[] {
  return blocks.filter((block) => Math.abs(blockCenter(block) - y) <= 0.6 * body && block.right <= x + 2);
}

function choiceBlock(text: string, x: number, y: number): Block {
  return { texts: [], x, textX: x, right: x, top: y, bottom: y, ys: [y], option: null, inline: false, choice: text };
}

function readPage(page: PdfPageText, carried: HeaderSet | null): PageRead {
  const read = itemsOf(page);
  if (!read.ok) return read.read;
  return layoutPage(page, read.items, carried);
}

function layoutPage(page: PdfPageText, { texts, boxes, bullets }: Items, carried: HeaderSet | null): PageRead {
  const fail = (reason: Exclude<UnreadReason, "unknown-glyph">): PageRead => ({ ok: false, unread: { page: page.page, reason, detail: DETAIL[reason] } });
  if (texts.length === 0 && boxes.length === 0) return fail("no-text");
  const lines = linesOf(texts, boxes);
  const body = bodyHeight(lines);
  const entries: Entry[] = [];

  // Column headers, such as "Yes" or "Yes" and "No", over boxes. They are not text of the page.
  const { sets, used: headerRuns } = headerSetsOf(
    lines.flatMap((line) => line.runs),
    [...boxes, ...bullets],
    body,
  );

  // Tables next. A line of column headers over boxes does not start a table.
  const used = new Set<Line>();
  lines.forEach((line, index) => {
    if (used.has(line) || line.runs.every((run) => headerRuns.has(run))) return;
    const table = tableAt(lines, index, body);
    if (table === null) return;
    for (const tableLine of table.used) used.add(tableLine);
    entries.push({ kind: "lines", top: table.top, x: 0, lines: table.lines, plain: false });
  });
  const runs = lines.filter((line) => !used.has(line)).flatMap((line) => line.runs);

  for (const bullet of bullets) {
    const set = setOver(sets, carried, bullet.y);
    if (set !== null && alignedHeader(set, bullet.x, bullet.width) !== null) return unreadGlyph(page.page, bullet.char, bullet.font);
  }

  // Each box goes to a column header that lines up with it, else to the run that starts right after it.
  const underHeader: { box: Box; set: HeaderSet; header: Header }[] = [];
  for (const box of boxes) {
    const set = setOver(sets, carried, box.y);
    const header = set === null ? null : alignedHeader(set, box.x, box.width);
    if (set !== null && header !== null) {
      underHeader.push({ box, set, header });
      continue;
    }
    const boxRight = box.x + box.width;
    const next = runs
      .filter((run) => !headerRuns.has(run) && run.mark === null && Math.abs(run.y - box.y) <= 0.6 * run.h && run.x >= boxRight - 2 && run.x <= boxRight + 1.5 * run.h)
      .sort((a, b) => a.x - b.x);
    const run = first(next);
    if (run === undefined) return fail(set === null ? "box-without-option" : "box-without-header");
    run.mark = box.state;
    run.markX = box.x;
  }

  const rest = runs.filter((run) => !headerRuns.has(run));
  const big = (run: Run) => run.h >= body + 1.5;
  const onLine = (list: readonly Run[], y: number) => list.some((run) => Math.abs(run.y - y) <= SAME_LINE);
  const headerBoxBeside = (y: number) => underHeader.some(({ box }) => Math.abs(box.y - y) <= 0.6 * body);
  const plainRight = (run: Run) => rest.some((other) => !other.bold && Math.abs(other.y - run.y) <= SAME_LINE && other.x > run.right);

  // The value column: the leftmost value that is on a line with a label at its left, after an inline box, or on a line
  // with a box under a column header.
  const starts: number[] = [];
  for (const run of rest) {
    if (run.bold || big(run)) continue;
    const label = rest.some((other) => other.bold && !big(other) && Math.abs(other.y - run.y) <= SAME_LINE && other.right < run.x);
    if (label || run.mark !== null || headerBoxBeside(run.y)) starts.push(run.mark === null ? run.x : run.markX);
  }
  const valueX = starts.length === 0 ? Infinity : Math.min(...starts) - 2;

  // A bold run is a label at the left of the value column, or anywhere with plain text at its right on its line, as in
  // two columns of labels and values.
  const labels: Run[] = [];
  const values: Run[] = [];
  const plain: Run[] = [];
  for (const run of rest) {
    if (big(run) && (run.bold || run.x < valueX) && /\p{L}/u.test(run.text)) {
      entries.push({ kind: "lines", top: run.y + run.h, x: run.x, lines: [`## ${run.text}`], plain: false });
    } else if (run.bold && !big(run) && run.mark === null && (run.x < valueX || plainRight(run))) labels.push(run);
    else if (run.x >= valueX || run.mark !== null) values.push(run);
    else plain.push(run);
  }

  // Label blocks: wrapped lines of one label. Two lines that each have a value on their own line are two labels.
  const labelBlocks: Run[][] = [];
  for (const run of [...labels].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const block = labelBlocks.find((candidate) => {
      const end = last(candidate);
      if (end === undefined || end.y - run.y <= 0 || end.y - run.y > WRAP * body || Math.abs(end.x - run.x) > 5) return false;
      return !(candidate.some((line) => onLine(values, line.y)) && onLine(values, run.y));
    });
    if (block !== undefined) block.push(run);
    else labelBlocks.push([run]);
  }

  // Value blocks: wrapped lines of one value or one option. A run after an inline box starts an option. A column header
  // between two lines splits them.
  const blocks: Block[] = [];
  const headerBetween = (upper: number, lower: number) => sets.some((set) => set.y < upper && set.y > lower);
  for (const run of [...values].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const block = blocks.find((candidate) => {
      const end = candidate.bottom;
      if (end - run.y <= 0 || end - run.y > WRAP * body || Math.abs(candidate.textX - run.x) > 5 || run.mark !== null) return false;
      const twoPairs = candidate.ys.some((y) => onLine(labels, y)) && onLine(labels, run.y);
      const twoOptions = candidate.ys.some((y) => headerBoxBeside(y)) && headerBoxBeside(run.y);
      return !twoPairs && !twoOptions && !headerBetween(end, run.y) && candidate.choice === null;
    });
    if (block !== undefined) {
      block.texts.push(run.text);
      block.bottom = run.y;
      block.ys.push(run.y);
      block.right = Math.max(block.right, run.right);
    } else {
      blocks.push({
        texts: [run.text],
        x: run.mark === null ? run.x : run.markX,
        textX: run.x,
        right: run.right,
        top: run.y,
        bottom: run.y,
        ys: [run.y],
        option: run.mark,
        inline: run.mark !== null,
        choice: null,
      });
    }
  }

  // The boxes under column headers. A single column ticks the option on the line of the box. Two or more columns give
  // the row one answer, beside the value on its line or alone.
  // The one block on the line of a box at its left, null for none, or "ambiguous" for more than one.
  const take = (x: number, y: number): Block | null | "ambiguous" => {
    const candidates = blocksLeftOf(blocks, x, y, body);
    if (candidates.length > 1) return "ambiguous";
    return first(candidates) ?? null;
  };
  for (const set of new Set(underHeader.map((entry) => entry.set))) {
    const inSet = underHeader.filter((entry) => entry.set === set);
    if (set.headers.length === 1) {
      for (const { box, header } of inSet) {
        const block = take(box.x, box.y);
        if (block === "ambiguous") return fail("box-ambiguous");
        if (block === null) blocks.push(choiceBlock(`${tickMark(box.state)} ${header.text}`, box.x, box.y));
        else if (block.option !== null || block.choice !== null) return fail("boxes-on-one-option");
        else block.option = box.state;
      }
      continue;
    }
    const rows: (typeof inSet)[] = [];
    for (const entry of [...inSet].sort((a, b) => b.box.y - a.box.y)) {
      const row = rows.find((candidate) => candidate.some((other) => Math.abs(other.box.y - entry.box.y) <= 0.6 * body));
      if (row === undefined) rows.push([entry]);
      else row.push(entry);
    }
    for (const row of rows) {
      if (new Set(row.map((entry) => entry.header)).size !== row.length) return fail("boxes-on-one-option");
      const ticks = row.filter((entry) => entry.box.state === "ticked").length;
      if (ticks > 1) return fail("two-ticks-in-row");
      if (ticks === 0) return fail("no-tick-in-row");
      const ordered = [...row].sort((a, b) => a.header.center - b.header.center);
      const text = ordered.map(({ box, header }) => `${tickMark(box.state)} ${header.text}`).join(" ");
      const left = Math.min(...row.map((entry) => entry.box.x));
      const y = row.reduce((sum, entry) => sum + entry.box.y, 0) / row.length;
      const block = take(left, y);
      if (block === "ambiguous") return fail("box-ambiguous");
      if (block === null) blocks.push(choiceBlock(text, left, y));
      else if (block.option !== null || block.choice !== null) return fail("boxes-on-one-option");
      else block.choice = text;
    }
  }
  blocks.sort((a, b) => (Math.abs(a.top - b.top) <= SAME_LINE ? a.x - b.x : b.top - a.top));

  // Units: each text block alone, and the options of a tick list together. Inline options on one line are one unit.
  // Inline options on separate lines join only when each line has one option, as in a list.
  const inlineOnLine = (y: number) => blocks.filter((block) => block.inline && Math.abs(block.top - y) <= SAME_LINE).length;
  const sameRow = (a: Block, b: Block) => Math.abs(a.top - b.top) <= SAME_LINE;
  const joins = (lastBlock: Block, block: Block) =>
    !block.inline || sameRow(lastBlock, block) || (inlineOnLine(lastBlock.top) === 1 && inlineOnLine(block.top) === 1);
  const units: Unit[] = [];
  for (const block of blocks) {
    const unit = last(units);
    const lastBlock = unit === undefined ? undefined : last(unit.blocks);
    if (
      block.option !== null &&
      unit?.kind === "ticks" &&
      lastBlock !== undefined &&
      lastBlock.inline === block.inline &&
      joins(lastBlock, block) &&
      lastBlock.bottom - block.top <= 2.8 * body &&
      !headerBetween(lastBlock.bottom, block.top)
    ) {
      unit.blocks.push(block);
    } else units.push({ kind: block.option === null ? "text" : "ticks", blocks: [block] });
  }

  // Each unit goes to the label block at its left that overlaps it most. On a tie, the nearer label wins, as in two
  // columns of labels and values. The span of a line is from 0.3 heights under its baseline to 0.8 heights over it.
  const span = (top: number, bottom: number): [number, number] => [bottom - 0.3 * body, top + 0.8 * body];
  const labelEntries: { entry: Extract<Entry, { kind: "label" }>; span: [number, number] }[] = [];
  for (const block of labelBlocks) {
    const top = first(block);
    const bottom = last(block);
    if (top === undefined || bottom === undefined) continue;
    labelEntries.push({
      entry: { kind: "label", top: top.y + 0.8 * body, x: top.x, label: joined(block.map((run) => run.text), "sentence"), units: [] },
      span: span(top.y, bottom.y),
    });
  }
  for (const unit of units) {
    const top = first(unit.blocks);
    const bottom = last(unit.blocks);
    if (top === undefined || bottom === undefined) continue;
    const [low, high] = span(top.top, bottom.bottom);
    let best: (typeof labelEntries)[number] | null = null;
    let most = 0;
    for (const candidate of labelEntries) {
      if (candidate.entry.x > top.x + 1) continue;
      const overlap = Math.min(high, candidate.span[1]) - Math.max(low, candidate.span[0]);
      if (overlap <= 0) continue;
      if (best === null || overlap > most + 0.5 || (Math.abs(overlap - most) <= 0.5 && candidate.entry.x > best.entry.x)) {
        best = candidate;
        most = overlap;
      }
    }
    if (best !== null) {
      best.entry.units.push(unit);
      best.entry.top = Math.max(best.entry.top, high);
    } else if (unit.kind === "ticks") entries.push({ kind: "orphan-ticks", top: high, x: top.x, unit });
    else entries.push({ kind: "lines", top: high, x: top.x, lines: [valueText(unit)], plain: true });
  }
  for (const { entry } of labelEntries) entries.push(entry);

  // Plain text: each line of runs that are not labels, values, or headings, such as a paragraph or a bullet.
  const plainLines: { y: number; runs: Run[] }[] = [];
  for (const run of plain) {
    const line = plainLines.find((entry) => Math.abs(entry.y - run.y) <= SAME_LINE);
    if (line === undefined) plainLines.push({ y: run.y, runs: [run] });
    else line.runs.push(run);
  }
  for (const line of plainLines) {
    const sorted = [...line.runs].sort((a, b) => a.x - b.x);
    let text = "";
    let previous: Run | undefined;
    for (const run of sorted) {
      if (previous === undefined) text = run.text;
      else text += run.x - previous.right < 3 * body ? ` ${run.text}` : ` | ${run.text}`;
      previous = run;
    }
    entries.push({ kind: "lines", top: line.y + 0.8 * body, x: first(sorted)?.x ?? 0, lines: [text], plain: true });
  }

  entries.sort((a, b) => (Math.abs(a.top - b.top) <= SAME_LINE ? a.x - b.x : b.top - a.top));
  const lowest = sets.reduce<HeaderSet | null>((low, set) => (low === null || set.y < low.y ? set : low), null);
  return { ok: true, entries, headers: lowest ?? carried };
}

function blockText(block: Block, wrap: "address" | "sentence"): string {
  const text = joined(block.texts, wrap);
  if (block.choice === null) return text;
  return text === "" ? block.choice : `${text} ${block.choice}`;
}

function valueText(unit: Unit): string {
  return unit.blocks.map((block) => blockText(block, "address")).join(" ");
}

function optionText(block: Block): string {
  return `${tickMark(block.option ?? "empty")} ${blockText(block, "sentence")}`;
}

// A tick list of inline boxes on one line reads inline: "[x] Yes [ ] No".
function inlineTicks(unit: Unit): boolean {
  const top = first(unit.blocks);
  return top !== undefined && unit.blocks.every((block) => block.inline && block.texts.length === 1 && Math.abs(block.top - top.top) <= SAME_LINE);
}

function optionLines(unit: Unit): string[] {
  return inlineTicks(unit) ? [unit.blocks.map(optionText).join(" ")] : unit.blocks.map(optionText);
}

function entryLines(entry: Entry): string[] {
  if (entry.kind === "lines") return entry.lines;
  if (entry.kind === "orphan-ticks") return optionLines(entry.unit);
  const parts: string[] = [];
  const after: string[] = [];
  for (const unit of entry.units) {
    if (unit.kind === "text") parts.push(valueText(unit));
    else if (inlineTicks(unit)) parts.push(unit.blocks.map(optionText).join(" "));
    else after.push(...optionLines(unit));
  }
  if (parts.length === 0 && after.length === 0) return [`## ${entry.label}`];
  const head = /[:?]$/.test(entry.label) ? entry.label : `${entry.label}:`;
  return [parts.length === 0 ? head : `${head} ${parts.join(" ")}`, ...after];
}

function isPlain(entry: Entry): boolean {
  return entry.kind === "lines" && entry.plain;
}

// The text of the pages, in page order, and the pages that code could not read.
export function layoutPdf(pages: readonly PdfPageText[]): PdfLayout {
  const unread: UnreadPage[] = [];
  const read: { page: number; entries: Entry[] | null; detail: string }[] = [];
  let carried: HeaderSet | null = null;
  for (const page of pages) {
    const result = readPage(page, carried);
    if (!result.ok) {
      unread.push(result.unread);
      read.push({ page: page.page, entries: null, detail: result.unread.detail });
      carried = null;
      continue;
    }
    carried = result.headers;
    // A tick list at the top of the page, with no label, joins the tick list of the label at the end of the page before.
    // Plain lines before the tick list, or after the label, do not count.
    const previous = last(read)?.entries ?? [];
    const firstAt = result.entries.findIndex((entry) => !isPlain(entry));
    const opening = result.entries[firstAt];
    const end = [...previous].reverse().find((entry) => !isPlain(entry));
    const endUnit = end?.kind === "label" ? last(end.units) : undefined;
    if (opening?.kind === "orphan-ticks" && endUnit?.kind === "ticks" && !inlineTicks(opening.unit)) {
      endUnit.blocks.push(...opening.unit.blocks);
      result.entries.splice(firstAt, 1);
    }
    read.push({ page: page.page, entries: result.entries, detail: "" });
  }
  const text = read
    .map(({ page, entries, detail }) => [`Page ${page}`, ...(entries === null ? [`(Not read. ${detail})`] : entries.flatMap(entryLines))].join("\n"))
    .join("\n\n");
  return { text, unread };
}
