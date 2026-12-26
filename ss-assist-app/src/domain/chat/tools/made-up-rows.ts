// The shape of a lookup with no real cell (slice 13 Task 49). With "Hide personal data", and with no choice yet, the chat gets
// the names of the columns, the form of each column, and made-up rows.
// Code makes each cell from the form of the whole column, and never from one real cell. So a made-up cell does not show the
// length or the words of a real one. Two things of the data show: the form, and the most digits of a number column.

export const MADE_UP_ROWS = 3;

type Rows = readonly (readonly (string | null)[])[];
export type MadeUpTable = { columns: { name: string; form: string }[]; rows: (string | null)[][] };

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const DAY = 86_400_000;
const START = Date.UTC(1900, 0, 1);
const isoDay = (n: number) => new Date(START + n * DAY).toISOString().slice(0, 10);

// The digits before the point of the longest number, so that a made-up number has the same size. 9 at most keeps it exact.
// It reads each cell, so a form calls it one time for a column, and not for each made-up cell.
const digitsOf = (cells: readonly string[]) => cells.reduce((most, cell) => Math.max(most, Math.min(9, /\d+/.exec(cell.replaceAll(",", ""))?.[0].length ?? 1)), 1);

function numbersFrom(cells: readonly string[], write: (value: number) => string): (n: number) => string {
  const start = 10 ** (digitsOf(cells) - 1);
  return (n) => write(start + n);
}

// The first form that each cell of the column has. make gives the made-up cell number n, from 1, and never the same one twice.
type Form = { name: string; has: RegExp; make: (cells: readonly string[]) => (n: number) => string };
const FORMS: readonly Form[] = [
  { name: "yes or no", has: /^(?:yes|no|y|n|true|false)$/i, make: () => (n) => `Made-up answer ${n}` },
  { name: "whole number", has: /^-?\d+$/, make: (cells) => numbersFrom(cells, (value) => String(value)) },
  { name: "number with decimals", has: new RegExp(`^-?${NUMBER}$`), make: (cells) => numbersFrom(cells, (value) => `${value}.25`) },
  { name: "amount of money", has: new RegExp(`^-?[£$€] ?${NUMBER}$`), make: (cells) => numbersFrom(cells, (value) => `${/[£$€]/.exec(cells[0]!)![0]}${value}`) },
  { name: "percentage", has: new RegExp(`^-?${NUMBER} ?%$`), make: () => (n) => `${n}%` },
  { name: "date", has: /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?$/, make: () => isoDay },
  { name: "date", has: /^\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|\d{4})$/, make: () => (n) => isoDay(n).split("-").reverse().join("/") },
  { name: "code of letters and digits", has: /^(?=.*\d)(?=.*\p{L})[\p{L}\d/_.-]+$/u, make: () => (n) => `XX${100 + n}` },
  { name: "one word", has: /^\S+$/, make: () => (n) => `Madeup${n}` },
  { name: "text", has: /^/, make: () => (n) => `Made-up text ${n}` },
];

// The keys of a cell for the comparison: its text with no regard to case and white space, and its number. So "10" is the same
// as "10.00" and "£10".
function keysOf(cell: string): string[] {
  const text = cell.replace(/\s+/gu, " ").trim().toLowerCase();
  const bare = text.replace(/[£$€%, ]/g, "");
  return bare !== "" && Number.isFinite(Number(bare)) ? [text, `number ${Number(bare)}`] : [text];
}

// isWhole is false when rows is a part of the lookup. A made-up number or date can then be a real cell that code did not read,
// so each cell is words that say what it is.
export function madeUpTable(columns: readonly string[], rows: Rows, isWhole: boolean): MadeUpTable {
  const used = new Set<string>();
  for (const row of rows) for (const cell of row) if (cell !== null) for (const key of keysOf(cell)) used.add(key);
  const count = Math.min(MADE_UP_ROWS, rows.length);
  const made = columns.map((name, at) => {
    const cells = rows.flatMap((row) => (row[at] ?? "").trim() || []);
    if (cells.length === 0) return { name, form: "empty", cells: Array.from({ length: count }, () => null) };
    const form = FORMS.find(({ has }) => cells.every((cell) => has.test(cell)))!;
    const make = isWhole ? form.make(cells) : (n: number) => `Made-up ${form.name} ${n}`;
    const own: string[] = [];
    for (let n = 1; own.length < count; n += 1) {
      const cell = make(n);
      const keys = keysOf(cell);
      if (keys.some((key) => used.has(key))) continue;
      for (const key of keys) used.add(key);
      own.push(cell);
    }
    return { name, form: form.name, cells: own };
  });
  return { columns: made.map(({ name, form }) => ({ name, form })), rows: Array.from({ length: count }, (_, row) => made.map(({ cells }) => cells[row]!)) };
}
