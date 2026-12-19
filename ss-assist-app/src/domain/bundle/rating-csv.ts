import type { RatingBody, RatingItemBody } from "../change/rating-names";
import { csvReasons } from "./rating-import";

// The rating file builder, slice 12 Task 8. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 8. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Interim: mapped CSV files", steps 2 to 5. RA is SchemeServe.RatingsApi.
// Pure functions. No request, no model.
//
// ratingCsv builds one rating file from one mapped rating, in the form of Core's writer (RA/BLL/RatingsService.cs:343-420):
// - Each table starts with a header row from the first row: "Name", or "Name:Parameter" when the parameter is not
//   empty. Each row then gives its values by column index, 0 to n-1.
// - Each cell is quoted, and a double quote in a cell becomes "".
// - A line of 80 "#" characters separates the tables. The builder writes the tables in the order of body.tables. It
//   relies on that order being the run index order, as RatingRead.body gives it (rating-names.ts, parseRatingRead).
// - The text is UTF-8, so "£" stays "£". Core's download encodes ASCII (Core fact 10). This file does not.
// The engine's reader (rating-lookups.ts, ratingCsvItems) must read the file to the items of the rating. So the builder
// refuses a rating that the file cannot hold, and gives the reasons:
// - the CSV checks of the mapped rating (rating-import.ts, csvReasons): a ":" in a name or a parameter, or a line break.
// - a row whose column indexes are not 0 to n-1 of the header, or whose names and parameters are not those of the
//   header. Core's writer takes the header from the first row only, so the file would lose the other names.
// - a header or a row whose first cell is empty. The engine's reader drops that line.
// - a condition with a range other than 0. The read gives the range in rangeMin and rangeMax (RA/Models/Rating.cs:132-133),
//   and Core's writer and reader hold no range (RA/BLL/RatingsService.cs:290-298, :383-386).
// rebuildLimits blocks a table with no row before the builder, in mappedRating. An empty value gives a warning only (slice
// 12 Task 10c), so it reaches the builder. The builder writes a null value as an empty cell, as Core's writer does.

export type RatingCsvResult = { ok: true; csv: string } | { ok: false; reasons: string[] };

// One rating file, with the values that the admin upload form needs.
export type RatingFileEntry = {
  fileName: string;
  schemeId: number;
  insurerId: number;
  riskGroupId: number;
  recordType: string;
  effectiveFromDate: string | null;
  effectiveToDate: string | null;
  // Slice 12 Task 9: the names of the target insurer and risk group, for the upload form. Null when the caller does not
  // know the name.
  insurerName: string | null;
  riskGroupName: string | null;
};

// The names of the target insurers and risk groups, by target id. Undefined when the caller does not know the name.
export type RatingFileNames = { insurer: (id: number) => string | undefined; riskGroup: (id: number) => string | undefined };

// Fixed text from code. Tables and rows count from 1.
export const RATING_CSV_TEXT = {
  columns: (table: number, row: number) =>
    `Row ${row} of table ${table} does not have the columns of the table header, with the same names and parameters. A rating file gives each table one header, so it cannot hold this row.`,
  emptyFirstCell: (table: number, row: number) =>
    `Row ${row} of table ${table} has an empty first cell. The rating file reader drops such a row, so a rating file cannot hold it.`,
  range: "A condition has a range, and a rating file cannot hold a range.",
  emptyHeader: (table: number) => `The header of table ${table} has an empty first cell. The rating file reader drops such a row, so a rating file cannot hold the table.`,
} as const;

const LINE_END = "\r\n";
const TABLE_SEPARATOR = "#".repeat(80);

function quoted(text: string): string {
  return `"${text.replaceAll('"', '""')}"`;
}

function headerText(item: RatingItemBody): string {
  return item.parameter === null || item.parameter === "" ? item.name : `${item.name}:${item.parameter}`;
}

// The items of a row by column index, or undefined when the column indexes are not 0 to n-1.
function columnsOf(items: readonly RatingItemBody[]): RatingItemBody[] | undefined {
  const columns = [...items].sort((a, b) => a.columnIndex - b.columnIndex);
  return columns.every((item, index) => item.columnIndex === index) ? columns : undefined;
}

type TableLines = { lines: string[]; reasons: string[] };

function tableLines(rows: RatingBody["tables"][number]["rows"], table: number): TableLines {
  const lines: string[] = [];
  const reasons: string[] = [];
  let header: string[] | undefined;
  for (const [index, value] of rows.entries()) {
    const rowNumber = index + 1;
    const columns = columnsOf([...value.conditions, ...value.actions]);
    if (columns === undefined) {
      reasons.push(RATING_CSV_TEXT.columns(table, rowNumber));
      continue;
    }
    const names = columns.map(headerText);
    if (header === undefined) {
      header = names;
      if (names[0] === "") {
        reasons.push(RATING_CSV_TEXT.emptyHeader(table));
        continue;
      }
      lines.push(names.map(quoted).join(","));
    } else if (names.length !== header.length || names.some((name, column) => name !== header?.[column])) {
      reasons.push(RATING_CSV_TEXT.columns(table, rowNumber));
      continue;
    }
    const cells = columns.map((item) => item.value ?? "");
    if (cells[0] === "") reasons.push(RATING_CSV_TEXT.emptyFirstCell(table, rowNumber));
    lines.push(cells.map(quoted).join(","));
  }
  return { lines, reasons };
}

// One rating file from one mapped rating, or each reason that a file cannot hold the rating.
export function ratingCsv(body: RatingBody): RatingCsvResult {
  const tables = body.tables.map((table, index) => tableLines(table.rows, index + 1));
  const ranged = body.tables.some((table) => table.rows.some((row) => row.conditions.some((item) => Boolean(item.rangeMin) || Boolean(item.rangeMax))));
  const reasons = [...csvReasons(body), ...(ranged ? [RATING_CSV_TEXT.range] : []), ...tables.flatMap((table) => table.reasons)];
  if (reasons.length > 0) return { ok: false, reasons: [...new Set(reasons)] };
  const lines = tables.flatMap((table, index) => (index > 0 ? [TABLE_SEPARATOR, ...table.lines] : table.lines));
  return { ok: true, csv: lines.map((line) => line + LINE_END).join("") };
}

// Lower case letters, digits, and "-" only.
function safePart(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// The date of the effective start date, such as 2026-01-01.
function startPart(effectiveFromDate: string | undefined): string {
  const date = effectiveFromDate === undefined ? undefined : /^\d{4}-\d{2}-\d{2}/.exec(effectiveFromDate)?.[0];
  return date ?? "no-start-date";
}

// The file name of a rating: target scheme, insurer, risk group, record type, and effective start date.
export function ratingFileName(body: RatingBody): string {
  return `rating-scheme${body.schemeId}-insurer${body.insurerId}-riskgroup${body.riskGroupId}-${safePart(body.recordType)}-${startPart(body.effectiveFromDate)}.csv`;
}

// One entry for each rating, in order. When two ratings get the same name, the later one gets "-2", "-3", and so on.
export function ratingFileList(bodies: readonly RatingBody[], names?: RatingFileNames): RatingFileEntry[] {
  const used = new Set<string>();
  return bodies.map((body) => {
    const name = ratingFileName(body);
    let fileName = name;
    for (let count = 2; used.has(fileName); count += 1) fileName = name.replace(/\.csv$/, `-${count}.csv`);
    used.add(fileName);
    return {
      fileName,
      schemeId: body.schemeId,
      insurerId: body.insurerId,
      riskGroupId: body.riskGroupId,
      recordType: body.recordType,
      effectiveFromDate: body.effectiveFromDate ?? null,
      effectiveToDate: body.effectiveToDate ?? null,
      insurerName: names?.insurer(body.insurerId) ?? null,
      riskGroupName: names?.riskGroup(body.riskGroupId) ?? null,
    };
  });
}

const LIST_HEADER = ["File", "Scheme", "Insurer", "Insurer name", "Risk group", "Risk group name", "Record type", "Effective from", "Effective to"];

// The list of files as CSV text: a header row, then one row for each file. Each cell is quoted.
export function ratingFileListCsv(entries: readonly RatingFileEntry[]): string {
  const rows = entries.map((entry) => [
    entry.fileName,
    String(entry.schemeId),
    String(entry.insurerId),
    entry.insurerName ?? "",
    String(entry.riskGroupId),
    entry.riskGroupName ?? "",
    entry.recordType,
    entry.effectiveFromDate ?? "",
    entry.effectiveToDate ?? "",
  ]);
  return [LIST_HEADER, ...rows].map((cells) => cells.map(quoted).join(",") + LINE_END).join("");
}
