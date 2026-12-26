import { itemKey, parseItemKey, type Note } from "./note";
import { columnsIssue, NOTES_COLUMNS, shown, type ColumnsIssue, type NotesTable } from "./table";

// The compare of the notes table that Assist sent with the table that SchemeServe has, and the file of the whole table
// (slice 13 Task 27). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "How a note is saved". Pure functions.
// PUT /datalookups/{id} replaces the whole table, so a fault can change the note of another person. So the compare
// reads each cell of each row, and not only the row that the save changed.

// The columns and the rows of a lookup as Core sent them.
export type FoundTable = { columns: unknown; rows: unknown };

// row is the key of the row, the Item cell. at is the place of the first character that differs, from 1.
export type TableDifference =
  // The lookup has no column. Core gives no columns when the table of the lookup is not there
  // (SchemeServe.DataLookupsApi/DAL/DataLookupData.cs:91-94, Core 8274e3ec7).
  | { kind: "no-table" }
  | { kind: "columns"; issue: ColumnsIssue }
  | { kind: "row-missing" | "row-extra" | "row-twice"; row: string }
  | { kind: "cell-count"; row: string; cells: number }
  | { kind: "cell"; row: string; column: string; wanted: string; found: string; at: number };

// The cells of a row as text. null is an empty cell, as in readNotes. A cell that is not text gives its JSON text.
function cellsOf(row: unknown): string[] {
  const items: unknown = typeof row === "object" && row !== null ? (row as { items?: unknown }).items : undefined;
  return (Array.isArray(items) ? items : []).map((cell: unknown) => (typeof cell === "string" ? cell : cell === null ? "" : (JSON.stringify(cell) ?? "")));
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

function firstDifference(wanted: string, found: string): number {
  let at = 0;
  while (at < wanted.length && wanted[at] === found[at]) at += 1;
  return at + 1;
}

// Every difference. An empty list means that SchemeServe has the table that Assist sent. The order of the rows has no
// meaning, because Core gives them in no defined order.
export function tableDifferences(wanted: NotesTable, found: FoundTable): TableDifference[] {
  if (listOf(found.columns).length === 0) return [{ kind: "no-table" }];
  const issue = columnsIssue(found.columns);
  if (issue !== undefined) return [{ kind: "columns", issue }];
  const rows = new Map<string, string[]>();
  const twice: TableDifference[] = [];
  for (const cells of listOf(found.rows).map(cellsOf)) {
    const row = cells[0] ?? "";
    if (rows.has(row)) twice.push({ kind: "row-twice", row });
    else rows.set(row, cells);
  }
  const differences = wanted.rows.flatMap(({ items }): TableDifference[] => {
    const [row] = items;
    const cells = rows.get(row);
    rows.delete(row);
    if (cells === undefined) return [{ kind: "row-missing", row }];
    if (cells.length !== items.length) return [{ kind: "cell-count", row, cells: cells.length }];
    return items.flatMap((cell, index): TableDifference[] =>
      cell === cells[index] ? [] : [{ kind: "cell", row, column: NOTES_COLUMNS[index].name, wanted: cell, found: cells[index], at: firstDifference(cell, cells[index]) }],
    );
  });
  return [...differences, ...[...rows.keys()].map((row): TableDifference => ({ kind: "row-extra", row })), ...twice];
}

// True when the two lists hold the same rows, in any order.
export function sameRows(a: unknown, b: unknown): boolean {
  const [left, right] = [a, b].map((rows) => listOf(rows).map((row) => JSON.stringify(cellsOf(row))).sort());
  return left.length === right.length && left.every((row, index) => row === right[index]);
}

// The item of a key in the words of an author, with its name when the notes have it.
function itemWords(row: string, notes: readonly Note[]): string {
  const item = parseItemKey(row);
  if (item === undefined) return `the item ${shown(row)}`;
  if (item.kind === "scheme") return "the scheme";
  const name = notes.find((note) => itemKey(note.item) === row)?.name ?? "";
  return `the ${item.kind} ${item.id}${name === "" || name === item.id ? "" : `, "${name}",`}`;
}

// The differences in words for the person: one line for each note. notes are the notes that Assist sent, for the names.
// Render a line as plain text.
export function differenceTexts(differences: readonly TableDifference[], notes: readonly Note[]): string[] {
  const open = new Set(differences.flatMap((difference) => (difference.kind === "cell" ? [difference.row] : [])));
  const hasText = new Set(differences.flatMap((difference) => (difference.kind === "cell" && difference.column.startsWith("Note") ? [difference.row] : [])));
  return differences.flatMap((difference): string[] => {
    if (difference.kind === "no-table") return ["SchemeServe has no notes of this scheme now. It can have lost them."];
    if (difference.kind === "columns") return ["The lookup of the notes has another form in SchemeServe, so Assist cannot read the notes there."];
    const item = itemWords(difference.row, notes);
    switch (difference.kind) {
      case "row-missing":
        return [`The note on ${item} is missing in SchemeServe.`];
      case "row-extra":
        return [`SchemeServe has a note on ${item} that Assist did not send.`];
      case "row-twice":
        return [`SchemeServe has the note on ${item} more than one time.`];
      case "cell-count":
        return [`The note on ${item} is not complete in SchemeServe.`];
      case "cell":
        // The first cell of a note gives its one line.
        if (!open.delete(difference.row)) return [];
        return [`The note on ${item} has another ${hasText.has(difference.row) ? "text" : "name, author, or date"} in SchemeServe.`];
    }
  });
}

const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

// The whole table as CSV, with the cells that Assist sends to Core. Each cell has quotes, so a comma or a line end in a
// note does not start a new cell. The cells keep their marks (protect in table.ts), so Excel runs no cell as a formula.
export function notesCsv({ columns, rows }: NotesTable): string {
  return [columns.map(({ name }) => name), ...rows.map(({ items }) => items)].map((cells) => `${cells.map(quoted).join(",")}\r\n`).join("");
}

export function notesFileName(schemeId: number): string {
  return `assist-notes-scheme-${schemeId}.csv`;
}
