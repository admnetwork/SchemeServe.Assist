import { foldKey, itemKey, NOTE_LIMIT, parseItemKey, validSavedAt, type Note, type NoteKind } from "./note";

// The notes of a scheme as the columns and rows of one data lookup, and back. Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Where the notes live". Pure functions: the client reads and writes.
// Source: ../SchemeServe.Core at 8274e3ec7. DB is SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs.
//
// What Core does to a table:
// - The first column is the primary key, NOT NULL (DB:478-482, :513-527). A duplicate gives 400 (DB:417-432).
// - An NVarChar column holds 4,000 characters (DB:489, :506).
// - Core drops a row with fewer items than columns, with no error (DB:355-365). So each row here has every cell.
// - Core changes no line end, space, quote, or empty text. It gives the rows in no defined order (DB:152-161).
// - Newtonsoft changes a cell that is only an ISO date and time, or only "/Date(1)/", to a date. See DATE_CELL.
// - The reply is UTF-8, so half of a surrogate pair is lost. So no column ends inside a pair.

const CELL_LIMIT = 4000;

const NOTE_COLUMNS = ["Note", "Note 2", "Note 3", "Note 4"] as const;

export type NotesColumn = { readonly position: number; readonly name: string; readonly dataType: "VarChar" | "NVarChar" };

export const NOTES_COLUMNS: readonly NotesColumn[] = ["Item", "Kind", "Name", ...NOTE_COLUMNS, "Author", "Date"].map((name, index) => ({
  position: index + 1,
  name,
  dataType: index === 0 ? "VarChar" : "NVarChar",
}));

const KIND_WORDS: Readonly<Record<NoteKind, string>> = { scheme: "Scheme", page: "Page", question: "Question", rule: "Rule", endorsement: "Endorsement" };

// The columns and the rows of the body of POST /datalookups/ and PUT /datalookups/{id} (DataLookupCreateBody).
export type NotesTable = { columns: NotesColumn[]; rows: { rowNumber: number; items: string[] }[] };

export function notesLookupName(schemeId: number): string {
  return `Assist notes - scheme ${schemeId}`;
}

// Cells that must not go to Core as they are.
// FORMULA_CELL: Excel can run a cell that starts with one of these characters as a formula.
// DATE_CELL: Core changes the text to a date. The test is wider than Newtonsoft's.
// Such a cell gets one apostrophe in front. The apostrophes at the start of a text are part of each test. So the read
// knows each apostrophe that the write added, and removes that one only. A text such as "'Thatched' roof" gets no mark.
const FORMULA_CELL = /^'*\s*[=+\-@]/;
const DATE_CELL = /^'*(?:\d.{9}T.{8,29}|\/Date\(.*\)\/)$/s;

const needsMark = (text: string) => FORMULA_CELL.test(text) || DATE_CELL.test(text);
const protect = (text: string) => (needsMark(text) ? `'${text}` : text);
const unprotect = (cell: string) => (cell.startsWith("'") && needsMark(cell) ? cell.slice(1) : cell);

const BROKEN_PAIR = /\p{Surrogate}/u;
const isPairAt = (text: string, end: number) => /^[\ud800-\udbff][\udc00-\udfff]/.test(text.slice(end - 1, end + 1));

// The note cells of a text, and the characters that did not fit.
function noteCells(text: string): { cells: string[]; over: number } {
  let rest = text;
  const cells = NOTE_COLUMNS.map(() => {
    let end = Math.min(CELL_LIMIT, rest.length);
    if (protect(rest.slice(0, end)).length > CELL_LIMIT) end -= 1;
    if (isPairAt(rest, end)) end -= 1;
    const cell = protect(rest.slice(0, end));
    rest = rest.slice(end);
    return cell;
  });
  return { cells, over: rest.length };
}

// Why the table cannot hold a text.
// - too-long: more than NOTE_LIMIT characters.
// - no-room: at most NOTE_LIMIT characters, but the marks and the unbroken pairs need more room. over is the number of
//   characters that do not fit. A text of 15,992 characters or fewer always fits.
// - broken-character: half of a surrogate pair, which Core cannot return.
export type NoteFit = { ok: true } | { ok: false; kind: "too-long"; length: number } | { ok: false; kind: "no-room"; over: number } | { ok: false; kind: "broken-character" };

export function noteFit(text: string): NoteFit {
  if (text.length > NOTE_LIMIT) return { ok: false, kind: "too-long", length: text.length };
  if (BROKEN_PAIR.test(text)) return { ok: false, kind: "broken-character" };
  const { over } = noteCells(text);
  return over > 0 ? { ok: false, kind: "no-room", over } : { ok: true };
}

export type NoteWriteIssue =
  | { kind: "bad-key" | "duplicate" | "bad-date" | "broken-character"; key: string }
  | { kind: "too-long"; key: string; length: number }
  | { kind: "no-room"; key: string; over: number }
  | { kind: "cell-too-long"; key: string; column: "Name" | "Author" };

function writeIssue({ item, name, text, author, savedAt }: Note): NoteWriteIssue | undefined {
  const key = itemKey(item);
  if (parseItemKey(key) === undefined) return { kind: "bad-key", key };
  if (!validSavedAt(savedAt)) return { kind: "bad-date", key };
  const fit = noteFit(text);
  if (!fit.ok) {
    if (fit.kind === "too-long") return { kind: fit.kind, key, length: fit.length };
    if (fit.kind === "no-room") return { kind: fit.kind, key, over: fit.over };
    return { kind: fit.kind, key };
  }
  if (BROKEN_PAIR.test(name + "\n" + author)) return { kind: "broken-character", key };
  if (protect(name).length > CELL_LIMIT) return { kind: "cell-too-long", key, column: "Name" };
  if (protect(author).length > CELL_LIMIT) return { kind: "cell-too-long", key, column: "Author" };
  return undefined;
}

// The whole table for the notes, or every reason that Core could not keep them. It never cuts a text.
export function notesTable(notes: readonly Note[]): { ok: true; table: NotesTable } | { ok: false; issues: NoteWriteIssue[] } {
  const issues: NoteWriteIssue[] = [];
  const rows = new Map<string, string[]>();
  for (const note of notes) {
    const key = itemKey(note.item);
    const issue = writeIssue(note) ?? (rows.has(foldKey(key)) ? { kind: "duplicate" as const, key } : undefined);
    if (issue !== undefined) issues.push(issue);
    else rows.set(foldKey(key), [key, KIND_WORDS[note.item.kind], protect(note.name), ...noteCells(note.text).cells, protect(note.author), note.savedAt]);
  }
  if (issues.length > 0) return { ok: false, issues };
  const sorted = [...rows].sort(([a], [b]) => (a < b ? -1 : 1));
  return { ok: true, table: { columns: [...NOTES_COLUMNS], rows: sorted.map(([, items], index) => ({ rowNumber: index + 1, items })) } };
}

// row counts from 1, in the order of the read.
export type NoteReadIssue = { kind: "columns" } | { kind: "bad-row"; row: number } | { kind: "bad-key" | "bad-kind" | "duplicate" | "gap" | "bad-date"; row: number; key: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameColumns(columns: unknown): boolean {
  return (
    Array.isArray(columns) &&
    columns.length === NOTES_COLUMNS.length &&
    NOTES_COLUMNS.every((wanted, index) => {
      const column: unknown = columns[index];
      return isObject(column) && column.position === wanted.position && column.name === wanted.name && column.dataType === wanted.dataType;
    })
  );
}

// The cells of a row as text, with null as "", or undefined when the row does not have one cell for each column.
function rowCells(row: unknown): string[] | undefined {
  if (!isObject(row) || !Array.isArray(row.items) || row.items.length !== NOTES_COLUMNS.length) return undefined;
  const cells: string[] = [];
  for (const item of row.items as unknown[]) {
    if (item !== null && typeof item !== "string") return undefined;
    cells.push(item ?? "");
  }
  return cells;
}

function readRow(value: unknown, row: number, seen: Set<string>): { note: Note } | { issue: NoteReadIssue } {
  const cells = rowCells(value);
  if (cells === undefined) return { issue: { kind: "bad-row", row } };
  const [key, kind, name] = cells;
  const parts = cells.slice(3, 3 + NOTE_COLUMNS.length);
  const [author, savedAt] = cells.slice(3 + NOTE_COLUMNS.length);
  const item = parseItemKey(key);
  if (item === undefined) return { issue: { kind: "bad-key", row, key } };
  if (seen.has(foldKey(key))) return { issue: { kind: "duplicate", row, key } };
  seen.add(foldKey(key));
  if (kind !== KIND_WORDS[item.kind]) return { issue: { kind: "bad-kind", row, key } };
  // The write fills the columns in order. An empty column before a full one means that a part of the note is lost.
  if (parts.some((part, index) => part === "" && parts.slice(index + 1).some((later) => later !== ""))) return { issue: { kind: "gap", row, key } };
  if (!validSavedAt(savedAt)) return { issue: { kind: "bad-date", row, key } };
  return { note: { item, name: unprotect(name), text: parts.map(unprotect).join(""), author: unprotect(author), savedAt } };
}

// The notes of the columns and rows that Core sent (DataLookupRecord). The read is strict, because another tool or
// person can edit the lookup: one issue refuses the whole table, so the caller never gets a part of the notes.
export function readNotes({ columns, rows }: { columns: unknown; rows: unknown }): { ok: true; notes: Note[] } | { ok: false; issues: NoteReadIssue[] } {
  if (!sameColumns(columns)) return { ok: false, issues: [{ kind: "columns" }] };
  if (!Array.isArray(rows)) return { ok: false, issues: [{ kind: "bad-row", row: 1 }] };
  const seen = new Set<string>();
  const read = rows.map((row: unknown, index) => readRow(row, index + 1, seen));
  const issues = read.flatMap((result) => ("issue" in result ? [result.issue] : []));
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, notes: read.flatMap((result) => ("note" in result ? [result.note] : [])) };
}

const count = (value: number) => value.toLocaleString("en-GB");

const KEY_SHOWN = 80;
const shownKey = (key: string) => `"${key.length > KEY_SHOWN ? `${key.slice(0, KEY_SHOWN)}...` : key}"`;

function reason(issue: NoteReadIssue | NoteWriteIssue): string {
  switch (issue.kind) {
    case "columns":
      return `The lookup does not have the columns of the notes table: ${NOTES_COLUMNS.map(({ name }) => name).join(", ")}.`;
    case "bad-row":
      return "The row does not have one text for each column.";
    case "bad-key":
      return "The item does not have a known kind and a valid id.";
    case "bad-kind":
      return "The Kind column does not agree with the item.";
    case "duplicate":
      return "Another row has the same item.";
    case "gap":
      return "A part of the note is empty, but a later part has text.";
    case "bad-date":
      return 'The date does not have the form "2026-12-24T10:15Z".';
    case "too-long":
      return `The note has ${count(issue.length)} characters. The limit is ${count(NOTE_LIMIT)}.`;
    case "no-room":
      return `The note is too long for its columns by ${count(issue.over)}. Make it shorter.`;
    case "broken-character":
      return "The text has a broken character.";
    case "cell-too-long":
      return `The ${issue.column} column holds at most ${count(CELL_LIMIT)} characters.`;
  }
}

// One issue in words, for the person. It holds no text of a note. Render it as plain text.
export function noteIssueText(issue: NoteReadIssue | NoteWriteIssue): string {
  const place = ["row" in issue ? `Row ${issue.row}` : "", "key" in issue ? shownKey(issue.key) : ""].filter((part) => part !== "").join(", ");
  return place === "" ? reason(issue) : `${place}: ${reason(issue)}`;
}

const noteLine = ({ item, name, text, author, savedAt }: Note) => JSON.stringify([itemKey(item), name, text, author, savedAt]);

// True when the two lists hold the same notes, in any order. Core gives the rows in no defined order.
export function sameNotes(a: readonly Note[], b: readonly Note[]): boolean {
  const [left, right] = [a, b].map((notes) => notes.map(noteLine).sort());
  return left.length === right.length && left.every((line, index) => line === right[index]);
}
