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
// - a condition with a range other than 0 whose value text does not give the range. The read gives the range in rangeMin
//   and rangeMax (RA/Models/Rating.cs:132-133). Core's writer and reader hold only the value (RA/BLL/RatingsService.cs:
//   290-298, :383-386). The value text of a range condition holds the range, such as "1-999" (slice 12 Task 10e). So a
//   file can hold the condition when its value text is "<min>-<max>" and the two numbers equal the range. The file
//   writes the value text as it is. An answer text with a dash, such as "1 - 2 metres", can also go in a file
//   (answerGivesRange).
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
  // What the person must check before the upload. Most files have none.
  check?: string;
};

// The names of the target insurers and risk groups, by target id. Undefined when the caller does not know the name.
export type RatingFileNames = { insurer: (id: number) => string | undefined; riskGroup: (id: number) => string | undefined };

// Fixed text from code. Tables and rows count from 1.
export const RATING_CSV_TEXT = {
  columns: (table: number, row: number) =>
    `Row ${row} of table ${table} does not have the columns of the table header, with the same names and parameters. A rating file gives each table one header, so it cannot hold this row.`,
  emptyFirstCell: (table: number, row: number) =>
    `Row ${row} of table ${table} has an empty first cell. The rating file reader drops such a row, so a rating file cannot hold it.`,
  range: (table: number, row: number, column: number, value: string | null, rangeMin: number, rangeMax: number) =>
    `Column ${column} of row ${row} of table ${table} has the value "${value ?? ""}" and the range ${rangeMin} to ${rangeMax}. A rating file holds only the value, so the value must give the range as "${rangeMin}-${rangeMax}". A rating file cannot hold this rating.`,
  // For a value that is not a range, or a range whose maximum is less than its minimum, such as 1 to 0. No value of the
  // form "<min>-<max>" can help then.
  rangeLost: (table: number, row: number, column: number, value: string | null, rangeMin: number, rangeMax: number) =>
    `Column ${column} of row ${row} of table ${table} has the value "${value ?? ""}" and the range ${rangeMin} to ${rangeMax}. A rating file holds only the value, and the value does not give this range. A rating file cannot hold this rating.`,
  // One note for each rating (answerTextOf), in the proposal and in the result of the files.
  answerText: (rating: string, value: string) => `${rating} has answers such as "${value}", which SchemeServe stores as a range. Check them after the upload.`,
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

// A decimal number in a fixed form, or undefined when the text is not a decimal number. The form has no "+", no leading
// zero, no trailing zero after the point, and no "-" for zero. So "1.50" and "1.5" give the same text.
function decimalText(text: string): string | undefined {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return undefined;
  const whole = match[2].replace(/^0+(?=\d)/, "");
  const fraction = (match[3] ?? "").replace(/0+$/, "");
  const digits = fraction === "" ? whole : `${whole}.${fraction}`;
  return digits === "0" ? "0" : `${match[1]}${digits}`;
}

// The decimal text of a number of the read. JSON gives a decimal of Core as a number, and the shortest text of a number
// gives the same decimal, such as 0.1. Undefined for a number with an exponent. Such a range then gets no file.
function rangeText(value: number | undefined): string | undefined {
  const text = String(value ?? 0);
  return /e/i.test(text) ? undefined : decimalText(text);
}

// The value text of a range condition is "<min>-<max>", with spaces allowed around each part. A minimum can be negative,
// such as "-5-10". The first "-" after the minimum is the separator, and a maximum can be negative too.
const RANGE_VALUE = /^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/;

// An answer text with a number, a dash, and a text that is not a number, such as "1 - 2 metres". The text after the dash
// must have a character that no number has, so "1 - 2,000" is not such a text.
const ANSWER_WITH_DASH = /^\s*(-?\d+(?:\.\d+)?)\s*-.*[^\d\s.,+-]/;

// In an import to dev on 2026-12-30, "1 - 2 metres" had the range 1 to 0, and "5 - 15 miles" had the range 5 to 0. So
// SchemeServe seems to read the number before the dash as the minimum, and to store 0 when the text after the dash is not
// a number. This is an inference from that data. The upload code is not in Core. The file holds the same value text, so
// an upload should give the same range again.
function answerGivesRange(item: RatingItemBody): boolean {
  if (!item.rangeMin && !item.rangeMax) return false;
  const answer = ANSWER_WITH_DASH.exec(item.value ?? "");
  const min = rangeText(item.rangeMin);
  return answer !== null && min !== undefined && rangeText(item.rangeMax) === "0" && decimalText(answer[1]) === min;
}

function valueGivesRange(item: RatingItemBody): boolean {
  if (answerGivesRange(item)) return true;
  const match = RANGE_VALUE.exec(item.value ?? "");
  if (!match) return false;
  const min = rangeText(item.rangeMin);
  const max = rangeText(item.rangeMax);
  return min !== undefined && max !== undefined && decimalText(match[1]) === min && decimalText(match[2]) === max;
}

// The reason for the first condition with a range other than 0 whose value text does not give the range. Tables, rows,
// and columns count from 1.
function rangeReason(body: RatingBody): string | undefined {
  for (const [tableIndex, table] of body.tables.entries()) {
    for (const [rowIndex, row] of table.rows.entries()) {
      for (const item of [...row.conditions].sort((a, b) => a.columnIndex - b.columnIndex)) {
        if (!item.rangeMin && !item.rangeMax) continue;
        if (valueGivesRange(item)) continue;
        const [min, max] = [item.rangeMin ?? 0, item.rangeMax ?? 0];
        const reason = max < min || ANSWER_WITH_DASH.test(item.value ?? "") ? RATING_CSV_TEXT.rangeLost : RATING_CSV_TEXT.range;
        return reason(tableIndex + 1, rowIndex + 1, item.columnIndex + 1, item.value, min, max);
      }
    }
  }
  return undefined;
}

// The first answer text of the rating that SchemeServe stores as a range (answerGivesRange), or undefined.
export function answerTextOf(body: RatingBody): string | undefined {
  const items = body.tables.flatMap(({ rows }) => rows.flatMap(({ conditions }) => conditions));
  return items.find(answerGivesRange)?.value ?? undefined;
}

// One rating file from one mapped rating, or each reason that a file cannot hold the rating.
export function ratingCsv(body: RatingBody): RatingCsvResult {
  const tables = body.tables.map((table, index) => tableLines(table.rows, index + 1));
  const range = rangeReason(body);
  const reasons = [...csvReasons(body), ...(range === undefined ? [] : [range]), ...tables.flatMap((table) => table.reasons)];
  if (reasons.length > 0) return { ok: false, reasons: [...new Set(reasons)] };
  // Core's writer puts an empty line after each table (RatingsService.cs:413), and each reader drops it.
  const lines = tables.flatMap((table, index) => [...(index > 0 ? [TABLE_SEPARATOR] : []), ...table.lines, ""]);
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
function startPart(effectiveFromDate: string | null | undefined): string {
  const date = effectiveFromDate == null ? undefined : /^\d{4}-\d{2}-\d{2}/.exec(effectiveFromDate)?.[0];
  return date ?? "no-start-date";
}

// The file name of a rating: target scheme, insurer, risk group, record type, and effective start date.
export function ratingFileName(body: Pick<RatingBody, "schemeId" | "insurerId" | "riskGroupId" | "recordType"> & { effectiveFromDate?: string | null }): string {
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

// The list of files as CSV text: a header row, then one row for each file. Each cell is quoted. The column "Check" is there only
// when a file needs a check.
export function ratingFileListCsv(entries: readonly RatingFileEntry[]): string {
  const hasCheck = entries.some(({ check }) => check !== undefined);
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
    ...(hasCheck ? [entry.check ?? ""] : []),
  ]);
  return [[...LIST_HEADER, ...(hasCheck ? ["Check"] : [])], ...rows].map((cells) => cells.map(quoted).join(",") + LINE_END).join("");
}
