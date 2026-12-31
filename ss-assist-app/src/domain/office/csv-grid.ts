// The CSV grid of the file viewer (slice 19 Task 26). It is a port of public/doc.js of ss-intent-assistant. It is pure.
// A row whose width differs from the header is "uneven". The grid keeps it as it is, and never pads it.

// A CSV with more rows than this is read only.
export const CSV_ROW_CAP = 5_000;

// The viewer shows at most this many columns. A CSV with a wider row is read only, because a person cannot see each cell.
export const CSV_COLUMN_CAP = 100;

export type Grid = Readonly<{ header: readonly string[]; rows: readonly (readonly string[])[] }>;

// readOnly: why a person cannot edit the grid. isBroken: the rows are not safe to show as a grid.
export type CsvParse = Grid & Readonly<{ readOnly?: string; isBroken?: true }>;

export const CSV_TEXT = {
  cap: (count: number) => `This file has ${count.toLocaleString("en-GB")} rows. You can edit a file of at most ${CSV_ROW_CAP.toLocaleString("en-GB")} rows, so this one is read only.`,
  columns: (count: number) => `This file has ${count.toLocaleString("en-GB")} columns. The viewer shows the first ${CSV_COLUMN_CAP} columns only, so the file is read only. The download has all of the columns.`,
  quote: "A quote in this file has no end, so the file is read only and shows as text. Correct the file, and open it again.",
} as const;

// The cells of the widest row.
export const gridWidth = ({ header, rows }: Grid): number => rows.reduce((most, row) => Math.max(most, row.length), header.length);

// How a row stood in the file: the written form of each cell beside its value, and the line end. An edit then changes the bytes of
// its cell only. The key is the array of the row, so a row that an edit does not touch keeps its form. A cell that the person
// changed, or a new cell, has no written form that fits its value.
type Written = Readonly<{ cells: readonly Readonly<{ value: string; raw: string }>[]; end: string }>;
const written = new WeakMap<readonly string[], Written>();
const NEW_CELL = { value: "", raw: "" };

// RFC 4180. A mark for the byte order at the start goes. CRLF, LF, and CR each end a row. A last line end adds no row.
export function parseCsv(text: string): CsvParse {
  const src = text.replace(/^\ufeff/, "");
  const records: string[][] = [];
  let cells: { value: string; raw: string }[] = [];
  // Where the written form of the cell starts.
  let from = 0;
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  // True until the field takes its first character. Only there does a quote open a quoted field.
  let fieldStart = true;
  const endCell = (at: number) => {
    row.push(cell);
    // A file above the cap is read only, so it needs no written form.
    if (records.length <= CSV_ROW_CAP) cells.push({ value: cell, raw: src.slice(from, at) });
    from = at + 1;
    cell = "";
    fieldStart = true;
  };
  const endRow = (end: string) => {
    written.set(row, { cells, end });
    records.push(row);
    row = [];
    cells = [];
  };
  for (let at = 0; at < src.length; at += 1) {
    const char = src[at]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (src[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
    } else if (char === ",") endCell(at);
    else if (char === "\r" || char === "\n") {
      endCell(at);
      const isPair = char === "\r" && src[at + 1] === "\n";
      endRow(isPair ? "\r\n" : char);
      if (isPair) at += 1;
      from = at + 1;
    } else {
      cell += char;
      fieldStart = false;
    }
  }
  if (!fieldStart || row.length > 0) {
    endCell(src.length);
    endRow("");
  }
  const [header = [], ...rows] = records;
  if (quoted) return { header, rows, readOnly: CSV_TEXT.quote, isBroken: true };
  const width = gridWidth({ header, rows });
  const limits = [...(rows.length > CSV_ROW_CAP ? [CSV_TEXT.cap(rows.length)] : []), ...(width > CSV_COLUMN_CAP ? [CSV_TEXT.columns(width)] : [])];
  return limits.length > 0 ? { header, rows, readOnly: limits.join(" ") } : { header, rows };
}

const csvCell = (text: string): string => (/[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text);

// A cell with its first value keeps its written form. A row of one new empty cell needs its quotes, or it reads back as no cell.
function rowText(row: readonly string[]): string {
  const { cells = [] } = written.get(row) ?? {};
  if (row.length === 1 && row[0] === "" && (cells[0] === undefined || cells[0].value !== "")) return '""';
  return row.map((value, col) => (cells[col]?.value === value ? cells[col]!.raw : csvCell(value))).join(",");
}

// Quotes only where a new text needs them. Each row keeps its line end. A new row takes the first line end of the file, or CRLF.
// An empty grid is an empty file.
export function formatCsv({ header, rows }: Grid): string {
  const all = header.length > 0 || rows.length > 0 ? [header, ...rows] : [];
  const ends = all.map((row) => written.get(row)?.end);
  const usual = ends.find((end) => end) ?? "\r\n";
  // Only the last row can have no line end. One empty cell with no line end needs its quotes, or the row goes.
  return all.map((row, index) => (ends[index] === "" && index === all.length - 1 ? rowText(row) || (row.length === 1 ? '""' : "") : `${rowText(row)}${ends[index] || usual}`)).join("");
}

// A changed row, with the written form of its first row. change makes the same change to the written forms.
function rowFrom(old: readonly string[], next: readonly string[], change: (cells: Written["cells"]) => Written["cells"] = (cells) => cells): readonly string[] {
  const form = written.get(old);
  if (form) written.set(next, { ...form, cells: change(form.cells) });
  return next;
}

// The edits. Each one gives a new grid and does not change its input. Rows that do not change keep their array, so the view
// renders only the changed rows.

// Pads the row only when the cell is after its end.
export function gridSetCell(grid: Grid, row: number, col: number, value: string): Grid {
  const rows = grid.rows.map((cells, index) => {
    if (index !== row) return cells;
    const next = [...cells];
    while (next.length < col) next.push("");
    next[col] = value;
    return rowFrom(cells, next);
  });
  return { header: grid.header, rows };
}

export const gridRenameHeader = (grid: Grid, col: number, name: string): Grid => ({ header: rowFrom(grid.header, grid.header.map((old, index) => (index === col ? name : old))), rows: grid.rows });

export const gridAddRow = (grid: Grid): Grid => ({ header: grid.header, rows: [...grid.rows, grid.header.map(() => "")] });

export const gridRemoveRow = (grid: Grid, row: number): Grid => ({ header: grid.header, rows: grid.rows.filter((_, index) => index !== row) });

// A new last column of the header. A short row stays short.
export function gridAddColumn(grid: Grid, name: string): Grid {
  const at = grid.header.length;
  const add = <T,>(cells: readonly T[], cell: T): T[] => [...cells.slice(0, at), cell, ...cells.slice(at)];
  return {
    header: rowFrom(grid.header, [...grid.header, name]),
    rows: grid.rows.map((row) => (row.length >= at ? rowFrom(row, add(row, ""), (cells) => add(cells, NEW_CELL)) : row)),
  };
}

export function gridRemoveColumn(grid: Grid, col: number): Grid {
  const without = <T,>(cells: readonly T[]): T[] => cells.filter((_, index) => index !== col);
  const drop = (row: readonly string[]) => (row.length > col ? rowFrom(row, without(row), without) : row);
  return { header: drop(grid.header), rows: grid.rows.map(drop) };
}

// The places of the uneven rows, in the grid as it is now.
export const gridUneven = (grid: Grid): number[] => grid.rows.flatMap((row, index) => (row.length === grid.header.length ? [] : [index]));
