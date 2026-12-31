import { fitsVarChar } from "../varchar";
import { isPlaceholder } from "./set-behaviour";

// One new row for a data lookup that a question takes its options from (docs/specs/idea/add-lookup-row.md). Pure functions.
// PUT /datalookups/{id} replaces the whole table, so the new table is each row of the read, as Core sent it, and one more row.
// Core is at 8274e3ec7. DL is SchemeServe.DataLookupsApi.

// The columns and the rows of a lookup as Core sent them.
export type LookupTable = { columns: readonly unknown[]; rows: readonly unknown[] };

// Why Assist adds no row to this lookup.
// - columns: more than one column. Assist does not know the other cells.
// - type: Core gives each cell as text (DL/DAL/DataLookupDb.cs:265-268), so a date or a number can change on its way back.
// - no-rows: another write can be in progress, or the table is lost. A write then makes the loss permanent.
// - bad-row: Core drops a row with too few cells, with no error (DL/DAL/DataLookupDb.cs:355-365).
export type TableIssue = "columns" | "type" | "no-rows" | "bad-row";
// - bracket: Core refuses "]" in the value of a lookup search (DL/BLL/DataLookupService.cs, ColumnContains), so no answer passes.
// - placeholder: a text such as "Please select" is a prompt, so it never shows as an option.
export type ValueIssue = "empty" | "same" | "bracket" | "placeholder" | "too-long" | "characters";

// The first column is the clustered key, and SQL Server takes 900 bytes for it. NVarChar uses 2 bytes for a character.
export const LOOKUP_VALUE_LIMIT = 450;

const TEXT_TYPES = new Set(["NVarChar", "VarChar"]);

const fieldOf = (value: unknown, name: string): unknown => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : undefined);

// The value of a row with exactly one text cell, or undefined.
function valueOf(row: unknown): string | undefined {
  const items = fieldOf(row, "items");
  return Array.isArray(items) && items.length === 1 && typeof items[0] === "string" ? items[0] : undefined;
}

export const lookupValues = (table: LookupTable): string[] => table.rows.map((row) => valueOf(row) ?? "");

export function tableIssue({ columns, rows }: LookupTable): TableIssue | undefined {
  if (columns.length === 0 || rows.length === 0) return "no-rows";
  if (columns.length > 1) return "columns";
  if (!TEXT_TYPES.has(String(fieldOf(columns[0], "dataType")))) return "type";
  return rows.every((row) => valueOf(row) !== undefined) ? undefined : "bad-row";
}

const fold = (value: string) => value.trim().toLowerCase();

export function valueIssue(table: LookupTable, value: string): ValueIssue | undefined {
  const text = value.trim();
  if (text === "") return "empty";
  if (text.includes("]")) return "bracket";
  if (isPlaceholder(text)) return "placeholder";
  if (text.length > LOOKUP_VALUE_LIMIT) return "too-long";
  if (fieldOf(table.columns[0], "dataType") === "VarChar" && ![...text].every(fitsVarChar)) return "characters";
  return lookupValues(table).some((item) => fold(item) === fold(text)) ? "same" : undefined;
}

// The rows to send: each row of the table with no change, in the same order, then the new one. Undefined when the table or
// the value has an issue, so no caller can send another body.
export function rowsWith(table: LookupTable, value: string): unknown[] | undefined {
  if (tableIssue(table) !== undefined || valueIssue(table, value) !== undefined) return undefined;
  const last = Math.max(...table.rows.map((row) => Number(fieldOf(row, "rowNumber")) || 0));
  return [...table.rows, { rowNumber: last + 1, items: [value.trim()] }];
}

// The sent values that the lookup does not have.
export function missingValues(sent: readonly string[], found: readonly string[]): string[] {
  const has = new Set(found);
  return sent.filter((value) => !has.has(value));
}

// The values as a CSV file with one column, so that a person can put a lost list back.
export function valuesCsv(column: unknown, values: readonly string[]): string {
  const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"\r\n`;
  return [String(fieldOf(column, "name") ?? ""), ...values].map(quoted).join("");
}
