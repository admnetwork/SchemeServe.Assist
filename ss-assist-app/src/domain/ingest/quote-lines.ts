// A tick box in a PDF transcript can stand on any line of a statement that wraps, and the words of another column can
// stand between those lines. The prompt asks for the pieces in the order of the page. The model sometimes gives the
// statement as one text with the marks at its end (2026-12-31). The quote check then drops the fact.
// This module gives the pieces in the order of the page, or null when it is not certain. quoteMatcher then checks them.

const MARKS = /\[[xX ]\](?:\s*\[[xX ]\])*/gu;
const END_MARKS = /\s*(\[[xX ]\](?:\s*\[[xX ]\])*)$/u;
// The most lines from one line of the statement to the next one. The marks can stand on the line between them.
const LINE_STEP = 2;

type Cell = { start: number; text: string };
export type Line = { cells: Cell[]; marks: Cell[] };

function fold(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

export function readLines(submission: string): Line[] {
  return submission.split("\n").map(readLine);
}

// The texts of a line that a column gap separates, and its runs of marks.
function readLine(line: string): Line {
  const marks = [...line.matchAll(MARKS)].map((match) => ({ start: match.index, text: match[0] }));
  const words = line.replace(MARKS, (run) => " ".repeat(run.length));
  const cells = [...words.matchAll(/\S+(?:[^\S\n]\S+)*/gu)].map((match) => ({ start: match.index, text: match[0] }));
  return { cells, marks };
}

// The pieces of a statement with marks at its end. Each line of the statement is a whole text of one column, no text of
// that column is skipped, one line only has marks, and the statement has one place. Else null.
export function statementPieces(quote: string, lines: readonly Line[]): string[] | null {
  const whole = fold(quote);
  const ending = END_MARKS.exec(whole);
  if (ending === null) return null;
  const statement = whole.slice(0, ending.index);
  const wanted = ending[1]!.replace(/\s/gu, "").toLowerCase();
  if (statement === "") return null;
  // Each place of the words counts, also one with other marks: a repeated statement can have another answer.
  const places: Map<number, Cell>[] = [];
  lines.forEach((line, at) => {
    for (const cell of line.cells) {
      const taken = takeLines(lines, at, cell, statement);
      if (taken !== null) places.push(taken);
    }
  });
  return places.length === 1 ? withMarks(lines, places[0]!, wanted) : null;
}

// The cells of the statement by line, from the cell on the line at.
function takeLines(lines: readonly Line[], at: number, first: Cell, statement: string): Map<number, Cell> | null {
  const taken = new Map<number, Cell>();
  let rest = statement;
  let cell = first;
  let row = at;
  for (;;) {
    if (rest !== cell.text && !rest.startsWith(`${cell.text} `)) return null;
    taken.set(row, cell);
    rest = rest.slice(cell.text.length).trimStart();
    if (rest === "") return taken;
    const from = row;
    let next: Cell | undefined;
    while (next === undefined && row < from + LINE_STEP) {
      row += 1;
      next = lines[row]?.cells.find((item) => item.start === first.start);
    }
    if (next === undefined) return null;
    cell = next;
  }
}

function withMarks(lines: readonly Line[], taken: ReadonlyMap<number, Cell>, wanted: string): string[] | null {
  const rows = [...taken.keys()];
  const column = taken.get(rows[0]!)!.start;
  const pieces: string[] = [];
  let runs = 0;
  for (let row = rows[0]!; row <= rows[rows.length - 1]!; row += 1) {
    const cell = taken.get(row);
    if (cell !== undefined) pieces.push(cell.text);
    for (const run of lines[row]!.marks) {
      if (run.text.replace(/\s/gu, "").toLowerCase() !== wanted) return null;
      if (run.start < column) return null;
      // Another text in the column or to its right can own the marks.
      if (lines[row]!.cells.some((item) => item !== cell && item.start >= column && item.start < run.start)) return null;
      runs += 1;
      pieces.push(run.text);
    }
  }
  return runs === 1 ? pieces : null;
}
