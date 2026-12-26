import { columnsIssue, NOTES_COLUMNS, noteIssueText, shown, type ColumnsIssue, type NotesTable } from "./table";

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

const PART_LIMIT = 30;

// The text of a cell from the place of the difference, with line ends as "\n" and "\r".
function partOf(cell: string, at: number): string {
  const rest = cell.slice(at - 1);
  const size = `(${cell.length.toLocaleString("en-GB")} characters in the cell)`;
  if (rest === "") return `no more text there ${size}`;
  return `${JSON.stringify(rest.length > PART_LIMIT ? `${rest.slice(0, PART_LIMIT)}...` : rest)} there ${size}`;
}

// One difference in words, for the person. It can hold a part of a note. Render it as plain text.
export function differenceText(difference: TableDifference): string {
  switch (difference.kind) {
    case "no-table":
      return "The lookup has no columns and no rows. SchemeServe can have lost its table.";
    case "columns":
      return noteIssueText(difference.issue);
    case "row-missing":
      return `Row ${shown(difference.row)}: SchemeServe does not have this row.`;
    case "row-extra":
      return `Row ${shown(difference.row)}: SchemeServe has this row, but Assist did not send it.`;
    case "row-twice":
      return `Row ${shown(difference.row)}: SchemeServe has this row more than one time.`;
    case "cell-count":
      return `Row ${shown(difference.row)}: the row has ${difference.cells} ${difference.cells === 1 ? "cell" : "cells"}. Assist sent ${NOTES_COLUMNS.length}.`;
    case "cell": {
      const { row, column, wanted, found, at } = difference;
      return `Row ${shown(row)}, column "${column}": the text differs from character ${at}. Assist sent ${partOf(wanted, at)}. SchemeServe has ${partOf(found, at)}.`;
    }
  }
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
