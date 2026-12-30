import { foldKey, itemKey, itemText, keyProblem, letterText, NOTE_KINDS, NOTE_LIMIT, parseItemKey, validSavedAt, type KeyProblem, type Note, type NoteKind } from "./note";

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

// The columns are the only mark of the format. The lookup has no version. So a change of the format must change the name
// of a column. Else this read takes a table of the new format as a table of this one.
export const NOTES_COLUMNS: readonly NotesColumn[] = ["Item", "Kind", "Name", ...NOTE_COLUMNS, "Author", "Date"].map((name, index) => ({
  position: index + 1,
  name,
  dataType: index === 0 ? "VarChar" : "NVarChar",
}));

const KIND_WORDS: Readonly<Record<NoteKind, string>> = { scheme: "Scheme", page: "Page", question: "Question", rule: "Rule", endorsement: "Endorsement" };

// The columns and the rows of the body of POST /datalookups/ and PUT /datalookups/{id} (DataLookupCreateBody).
export type NotesTable = { columns: NotesColumn[]; rows: { rowNumber: number; items: string[] }[] };

// True for the notes lookup of any scheme. Assist does not offer such a lookup as an answer list.
export function isNotesLookupName(name: string): boolean {
  return /^Assist notes - scheme [1-9]\d*$/.test(name);
}

export function notesLookupName(schemeId: number): string {
  return `Assist notes - scheme ${schemeId}`;
}

// Cells that must not go to Core as they are.
// FORMULA_CELL: Excel can run a cell that starts with one of these characters as a formula.
// The mark protects the start of a cell only. It does not protect the CSV file that Core makes from the lookup: Core
// writes each cell with no quotes (DataLookupsApi/DAL/DataLookupFileArchive.cs:80). So a comma or a line end in a note
// starts a new cell there, and that cell can start with "=". The file that Assist offers quotes each cell (notesCsv in read-back.ts).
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

// same-key: other is the key of another note, and Core sees the two keys as one key.
export type NoteWriteIssue =
  | (KeyProblem & { key: string })
  | { kind: "bad-date"; key: string }
  | { kind: "same-key"; key: string; other: string }
  | { kind: "broken-character"; key: string; column: "Note" | "Name" | "Author" }
  | { kind: "too-long"; key: string; length: number }
  | { kind: "no-room"; key: string; over: number }
  | { kind: "cell-too-long"; key: string; column: "Name" | "Author" };

function writeIssue({ item, name, text, author, savedAt }: Note): NoteWriteIssue | undefined {
  const key = itemKey(item);
  const problem = keyProblem(key);
  if (problem !== undefined) return { ...problem, key };
  if (!validSavedAt(savedAt)) return { kind: "bad-date", key };
  const fit = noteFit(text);
  if (!fit.ok) {
    if (fit.kind === "too-long") return { kind: fit.kind, key, length: fit.length };
    if (fit.kind === "no-room") return { kind: fit.kind, key, over: fit.over };
    return { kind: fit.kind, key, column: "Note" };
  }
  for (const [column, value] of [["Name", name], ["Author", author]] as const) {
    if (BROKEN_PAIR.test(value)) return { kind: "broken-character", key, column };
    if (protect(value).length > CELL_LIMIT) return { kind: "cell-too-long", key, column };
  }
  return undefined;
}

// The whole table for the notes, or every reason that Core could not keep them. It never cuts a text.
export function notesTable(notes: readonly Note[]): { ok: true; table: NotesTable } | { ok: false; issues: NoteWriteIssue[] } {
  const issues: NoteWriteIssue[] = [];
  const rows = new Map<string, string[]>();
  for (const note of notes) {
    const key = itemKey(note.item);
    const other = rows.get(foldKey(key))?.[0];
    const issue = writeIssue(note) ?? (other === undefined ? undefined : { kind: "same-key" as const, key, other });
    if (issue !== undefined) issues.push(issue);
    else rows.set(foldKey(key), [key, KIND_WORDS[note.item.kind], protect(note.name), ...noteCells(note.text).cells, protect(note.author), note.savedAt]);
  }
  if (issues.length > 0) return { ok: false, issues };
  const sorted = [...rows].sort(([a], [b]) => (a < b ? -1 : 1));
  return { ok: true, table: { columns: [...NOTES_COLUMNS], rows: sorted.map(([, items], index) => ({ rowNumber: index + 1, items })) } };
}

// The first column that differs, with what is wrong. position is the position of the wanted column, or of the extra one.
export type ColumnsIssue = { kind: "columns"; position: number } & (
  | { wrong: "missing"; wanted: string }
  | { wrong: "extra"; found: string }
  | { wrong: "name" | "type"; name: string; wanted: string; found: string }
  | { wrong: "position"; name: string; found: number }
);

// row counts from 1, in the order of the read. key is absent when the row has no key.
export type NoteReadIssue =
  | ColumnsIssue
  | { kind: "no-rows" }
  | { kind: "cell-count"; row: number; key?: string; cells: number }
  | { kind: "not-text"; row: number; key?: string; column: string }
  | (KeyProblem & { row: number; key: string })
  | { kind: "bad-kind" | "duplicate" | "bad-date"; row: number; key: string }
  | { kind: "gap"; row: number; key: string; column: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const textOf = (value: unknown) => (typeof value === "string" ? value : "");

// The position that the column gives, or its place in the list when it gives none.
const placeOf = (column: Record<string, unknown>, index: number) => (typeof column.position === "number" ? column.position : index + 1);

export function columnsIssue(columns: unknown): ColumnsIssue | undefined {
  const list = (Array.isArray(columns) ? columns : []).map((column: unknown) => (isObject(column) ? column : {}));
  for (const [index, { position, name, dataType }] of NOTES_COLUMNS.entries()) {
    const column = list[index];
    const at = list.findIndex((other) => other.name === name);
    const place = at < 0 ? position : placeOf(list[at], at);
    if (at >= 0 && (at !== index || place !== position)) return { kind: "columns", wrong: "position", position, name, found: place === position ? at + 1 : place };
    if (column === undefined) return { kind: "columns", wrong: "missing", position, wanted: name };
    if (column.name !== name) return { kind: "columns", wrong: "name", position, name, wanted: name, found: textOf(column.name) };
    // Core reads a type name in any case and writes the member name of SqlDbType
    // (SchemeServe.Libs/SchemeServe.Core.Common/Extensions/Enum.cs, TryParse and ToPrettyString).
    const type = textOf(column.dataType);
    if (type.toLowerCase() !== dataType.toLowerCase()) return { kind: "columns", wrong: "type", position, name, wanted: dataType, found: type };
  }
  const extra = list[NOTES_COLUMNS.length];
  return extra === undefined ? undefined : { kind: "columns", wrong: "extra", position: placeOf(extra, NOTES_COLUMNS.length), found: textOf(extra.name) };
}

// The cells of a row as text, with null as "".
function rowCells(value: unknown, row: number): { cells: string[] } | { issue: NoteReadIssue } {
  const items: unknown[] = isObject(value) && Array.isArray(value.items) ? value.items : [];
  const key = textOf(items[0]) === "" ? {} : { key: textOf(items[0]) };
  if (items.length !== NOTES_COLUMNS.length) return { issue: { kind: "cell-count", row, ...key, cells: items.length } };
  const cells: string[] = [];
  for (const [index, item] of items.entries()) {
    if (item !== null && typeof item !== "string") return { issue: { kind: "not-text", row, ...key, column: NOTES_COLUMNS[index].name } };
    cells.push(item ?? "");
  }
  return { cells };
}

function readRow(value: unknown, row: number, seen: Set<string>): { note: Note } | { issue: NoteReadIssue } {
  const read = rowCells(value, row);
  if ("issue" in read) return read;
  const { cells } = read;
  const [key, kind, name] = cells;
  const parts = cells.slice(3, 3 + NOTE_COLUMNS.length);
  const [author, savedAt] = cells.slice(3 + NOTE_COLUMNS.length);
  const item = parseItemKey(key);
  if (item === undefined) return { issue: { ...(keyProblem(key) ?? { kind: "bad-key" }), row, key } };
  if (seen.has(foldKey(key))) return { issue: { kind: "duplicate", row, key } };
  seen.add(foldKey(key));
  if (kind !== KIND_WORDS[item.kind]) return { issue: { kind: "bad-kind", row, key } };
  // The write fills the columns in order. An empty column before a full one means that a part of the note is lost.
  const gap = parts.findIndex((part, index) => part === "" && parts.slice(index + 1).some((later) => later !== ""));
  if (gap >= 0) return { issue: { kind: "gap", row, key, column: NOTE_COLUMNS[gap] } };
  if (!validSavedAt(savedAt)) return { issue: { kind: "bad-date", row, key } };
  return { note: { item, name: unprotect(name), text: parts.map(unprotect).join(""), author: unprotect(author), savedAt } };
}

// The notes of the columns and rows that Core sent (DataLookupRecord). The read is strict, because another tool or
// person can edit the lookup: one issue refuses the whole table, so the caller never gets a part of the notes.
export function readNotes({ columns, rows }: { columns: unknown; rows: unknown }): { ok: true; notes: Note[] } | { ok: false; issues: NoteReadIssue[] } {
  const wrongColumn = columnsIssue(columns);
  if (wrongColumn !== undefined) return { ok: false, issues: [wrongColumn] };
  if (!Array.isArray(rows)) return { ok: false, issues: [{ kind: "no-rows" }] };
  const seen = new Set<string>();
  const read = rows.map((row: unknown, index) => readRow(row, index + 1, seen));
  const issues = read.flatMap((result) => ("issue" in result ? [result.issue] : []));
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, notes: read.flatMap((result) => ("note" in result ? [result.note] : [])) };
}

const count = (value: number) => value.toLocaleString("en-GB");

// A value of the lookup in a text, cut to 80 characters.
const SHOWN_LIMIT = 80;
export const shown = (value: string) => `"${value.length > SHOWN_LIMIT ? `${value.slice(0, SHOWN_LIMIT)}...` : value}"`;

// The item of a key in words, such as "the question ShopName". A key that is not valid shows its id as a quotation.
export function keyText(key: string): string {
  const item = parseItemKey(key);
  if (item) return itemText(item);
  const kind = NOTE_KINDS.find((known) => key.startsWith(`${known}:`));
  return kind === undefined ? `the item ${shown(key)}` : `the ${kind} ${shown(key.slice(kind.length + 1))}`;
}

function columnsText(issue: ColumnsIssue): string {
  switch (issue.wrong) {
    case "missing":
      return `Column ${issue.position} is missing. It must be "${issue.wanted}".`;
    case "extra":
      return `Column ${issue.position}, ${shown(issue.found)}, is not a column of the notes table.`;
    case "name":
      return `Column ${issue.position} has the name ${shown(issue.found)}. It must be "${issue.wanted}".`;
    case "type":
      return `Column ${issue.position}, "${issue.name}", has the type ${shown(issue.found)}. It must be "${issue.wanted}".`;
    case "position":
      return `The column "${issue.name}" has the position ${issue.found}. It must have the position ${issue.position}.`;
  }
}

// How two keys differ that foldKey sees as one key.
function keyDifference(key: string, other: string): string {
  if (key.length === other.length) return "case";
  return key.trimEnd() === other.trimEnd() ? "spaces at the end" : "case and in spaces at the end";
}

const isRead = (issue: NoteReadIssue | NoteWriteIssue) => "row" in issue;

// What is wrong, and for a write what to do next. A read has one next step for each row: NEXT_ROW.
function reason(issue: Exclude<NoteReadIssue | NoteWriteIssue, ColumnsIssue>): string {
  switch (issue.kind) {
    case "no-rows":
      return "SchemeServe sent no list of rows. Load the notes again.";
    case "cell-count":
      return `The row has ${issue.cells} cells. It must have ${NOTES_COLUMNS.length}.`;
    case "not-text":
      return `The cell in the column "${issue.column}" is not text.`;
    case "bad-key":
      return `The item does not have a known kind and a valid id.${isRead(issue) ? "" : " It cannot have a note."}`;
    case "bad-letter":
      return `${letterText(issue.letter)}${isRead(issue) ? "" : " Change the system id or the page id."}`;
    case "bad-kind":
      return "The Kind column does not agree with the item.";
    case "duplicate":
      return "Another row has the same item.";
    case "same-key":
      return issue.key === issue.other
        ? "Two notes have the same item. Load the notes again."
        : `This key and ${shown(issue.other)} differ only in ${keyDifference(issue.key, issue.other)}. SchemeServe sees them as one key, so only one of them can have a note. Load the scheme again. If it has both ids, change one of them.`;
    case "gap":
      return `The column "${issue.column}" is empty, but a later part of the note has text.`;
    case "bad-date":
      return `The date does not have the form "2026-12-24T10:15Z".${isRead(issue) ? "" : " Save the note again."}`;
    case "too-long":
      return `The note has ${count(issue.length)} characters. The limit is ${count(NOTE_LIMIT)}. Make the note shorter.`;
    case "no-room":
      return `The note is too long for its columns by ${count(issue.over)}. Make the note shorter.`;
    case "broken-character":
      return `The ${issue.column} text has a broken character. Remove the character.`;
    case "cell-too-long":
      return `The ${issue.column} column holds at most ${count(CELL_LIMIT)} characters. Make the text shorter.`;
  }
}

const NEXT_COLUMNS = "Correct the columns of the lookup in SchemeServe, then load the notes again.";
const NEXT_ROW = "Correct the row in the lookup in SchemeServe, then load the notes again.";

// One issue in words, for the person, with the next step. It holds no text of a note. Render it as plain text.
export function noteIssueText(issue: NoteReadIssue | NoteWriteIssue): string {
  if (issue.kind === "columns") return `${columnsText(issue)} ${NEXT_COLUMNS}`;
  const place = ["row" in issue ? `Row ${issue.row}` : "", "key" in issue && issue.key !== undefined ? shown(issue.key) : ""].filter((part) => part !== "").join(", ");
  const text = isRead(issue) ? `${reason(issue)} ${NEXT_ROW}` : reason(issue);
  return place === "" ? text : `${place}: ${text}`;
}

const noteLine = ({ item, name, text, author, savedAt }: Note) => JSON.stringify([itemKey(item), name, text, author, savedAt]);

// True when the two lists hold the same notes, in any order. Core gives the rows in no defined order.
export function sameNotes(a: readonly Note[], b: readonly Note[]): boolean {
  const [left, right] = [a, b].map((notes) => notes.map(noteLine).sort());
  return left.length === right.length && left.every((line, index) => line === right[index]);
}
