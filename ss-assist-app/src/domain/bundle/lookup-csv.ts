import { rowRuns } from "./large-lookups";
import type { BundleRecord } from "./types";

// The CSV file of a lookup that the person uploads by hand (slice 19 Task 28): a header row with the column names in the order
// of their positions, then the rows. The CSV that Core keeps of a lookup joins the values with a comma and has no quotes
// (DataLookupsApi/DAL/DataLookupFileArchive.cs, ConvertDataLookupToCSV). So only a value that needs quotes gets them, and the
// result counts those values.

const LINE_END = "\r\n";

// quoted: the values that need quotes. blank: the rows that would be a blank line, with quotes. short: the rows with fewer values than columns.
export type LookupCsvCount = { rows: number; quoted: number; blank: number; short: number };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function columnNamesInOrder(columns: readonly unknown[]): string[] {
  return columns
    .filter(isObject)
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map(({ name }) => (typeof name === "string" ? name : ""));
}

// The file in pieces. `count` holds the whole count after the last piece.
export function* lookupCsvPieces(columns: readonly unknown[], records: readonly BundleRecord[], count: LookupCsvCount): Generator<Uint8Array> {
  const encoder = new TextEncoder();
  const cell = (value: unknown): string => {
    const text = value === null || value === undefined ? "" : String(value);
    if (!/[",\r\n]/.test(text)) return text;
    count.quoted += 1;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const names = columnNamesInOrder(columns);
  yield encoder.encode(names.map(cell).join(",") + LINE_END);
  for (const run of rowRuns(records)) {
    let text = "";
    for (const row of run) {
      const items: readonly unknown[] = isObject(row) && Array.isArray(row.items) ? row.items : [];
      if (items.length < names.length) count.short += 1;
      count.rows += 1;
      const line = items.map(cell).join(",");
      // An upload can skip a blank line, and the row then goes with no error.
      const isBlank = line === "" && names.length === 1;
      if (isBlank) count.blank += 1;
      text += (isBlank ? '""' : line) + LINE_END;
    }
    yield encoder.encode(text);
  }
}

// A file name with the target id, so that no two lookups have the same one.
export function lookupFileName({ name, targetId }: { name: string; targetId: number }): string {
  const part = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `lookup-${targetId}${part === "" ? "" : `-${part}`}.csv`;
}
