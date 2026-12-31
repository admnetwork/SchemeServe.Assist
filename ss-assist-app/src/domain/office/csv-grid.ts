// The CSV grid of the file viewer (slice 19 Task 26). It is a port of public/doc.js of ss-intent-assistant. It is pure.
// A row whose width differs from the header is "uneven". The grid keeps it as it is, and never pads it.

// A CSV with more rows than this is read only.
export const CSV_ROW_CAP = 5_000;

export type Grid = Readonly<{ header: readonly string[]; rows: readonly (readonly string[])[] }>;

// readOnly: why a person cannot edit the grid. isBroken: the rows are not safe to show as a grid.
export type CsvParse = Grid & Readonly<{ readOnly?: string; isBroken?: true }>;

export const CSV_TEXT = {
  cap: (count: number) => `This file has ${count.toLocaleString("en-GB")} rows. You can edit a file of at most ${CSV_ROW_CAP.toLocaleString("en-GB")} rows, so this one is read only.`,
  quote: "A quote in this file has no end, so the file is read only and shows as text. Correct the file, and open it again.",
} as const;

// RFC 4180. A mark for the byte order at the start goes. CRLF, LF, and CR each end a row. A last line end adds no row.
export function parseCsv(text: string): CsvParse {
  const src = text.replace(/^\ufeff/, "");
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  // True until the field takes its first character. Only there does a quote open a quoted field.
  let fieldStart = true;
  const endCell = () => {
    row.push(cell);
    cell = "";
    fieldStart = true;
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
    } else if (char === ",") endCell();
    else if (char === "\r" || char === "\n") {
      endCell();
      records.push(row);
      row = [];
      if (char === "\r" && src[at + 1] === "\n") at += 1;
    } else {
      cell += char;
      fieldStart = false;
    }
  }
  if (!fieldStart || row.length > 0) {
    endCell();
    records.push(row);
  }
  const [header = [], ...rows] = records;
  if (quoted) return { header, rows, readOnly: CSV_TEXT.quote, isBroken: true };
  return rows.length > CSV_ROW_CAP ? { header, rows, readOnly: CSV_TEXT.cap(rows.length) } : { header, rows };
}

const csvCell = (text: string): string => (/[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text);

// Quotes only where the text needs them. CRLF ends each row. An empty grid is an empty file.
export function formatCsv({ header, rows }: Grid): string {
  const all = header.length > 0 || rows.length > 0 ? [header, ...rows] : [];
  // A row of one empty cell needs its quotes, or it reads back as no cell.
  return all.map((row) => `${row.length === 1 && row[0] === "" ? '""' : row.map(csvCell).join(",")}\r\n`).join("");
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
    return next;
  });
  return { header: grid.header, rows };
}

export const gridRenameHeader = (grid: Grid, col: number, name: string): Grid => ({ header: grid.header.map((old, index) => (index === col ? name : old)), rows: grid.rows });

export const gridAddRow = (grid: Grid): Grid => ({ header: grid.header, rows: [...grid.rows, grid.header.map(() => "")] });

export const gridRemoveRow = (grid: Grid, row: number): Grid => ({ header: grid.header, rows: grid.rows.filter((_, index) => index !== row) });

// A new last column of the header. A short row stays short.
export function gridAddColumn(grid: Grid, name: string): Grid {
  const at = grid.header.length;
  return { header: [...grid.header, name], rows: grid.rows.map((row) => (row.length >= at ? [...row.slice(0, at), "", ...row.slice(at)] : row)) };
}

export function gridRemoveColumn(grid: Grid, col: number): Grid {
  const drop = (row: readonly string[]) => (row.length > col ? row.filter((_, index) => index !== col) : row);
  return { header: drop(grid.header), rows: grid.rows.map(drop) };
}

// The places of the uneven rows, in the grid as it is now.
export const gridUneven = (grid: Grid): number[] => grid.rows.flatMap((row, index) => (row.length === grid.header.length ? [] : [index]));
