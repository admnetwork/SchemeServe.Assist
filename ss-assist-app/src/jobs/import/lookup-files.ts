import { lookupSizeText, usedByText, type ManualLookup } from "../../domain/bundle/large-lookups";
import { lookupCsvPieces, lookupFileName, type LookupCsvCount } from "../../domain/bundle/lookup-csv";
import type { BundleRecord } from "../../domain/bundle/types";
import { zipPieces, type PieceFile } from "../../domain/bundle/zip-pieces";

// The lookups that the person uploads by hand after an import (slice 19 Task 28): their words, and the zip with one CSV file
// for each lookup and a list. The result page, the result file, and the list have the same words.
// Assist makes the zip from the loaded bundle when the person asks for it, and keeps no copy.

const rowsText = (rows: number) => rows.toLocaleString("en-GB");

export const LOOKUP_FILES_TEXT = {
  title: (count: number) => (count === 1 ? "This lookup needs a manual upload" : `These ${count} lookups need a manual upload`),
  why: (count: number) =>
    count === 1
      ? "It was too large for Assist to send, so Assist created it empty. Until its rows are there, prices and rule results that use it can be wrong, with no error."
      : "They were too large for Assist to send, so Assist created them empty. Until their rows are there, prices and rule results that use them can be wrong, with no error.",
  expected: ({ rows }: Pick<ManualLookup, "rows">) => `Expected row count: ${rowsText(rows)}.`,
  now: ({ rowsNow }: Pick<ManualLookup, "rowsNow">) => (rowsNow ? `At its last read, Assist found ${rowsText(rowsNow)} rows in SchemeServe.` : undefined),
  steps: (count: number, environment: string): readonly string[] => [
    count === 1 ? `The lookup is on ${environment}, empty. Add the rows to it. Do not add a new lookup.` : `The lookups are on ${environment}, empty. Add the rows to them. Do not add new lookups.`,
    count === 1 ? "In SchemeServe, find the lookup by its name and id, and upload its file." : "In SchemeServe, find each lookup by its name and id, and upload its file.",
    "Upload one file at a time.",
    "The SchemeServe page can time out on a large file. That does not mean that the upload failed. Wait, then reload the page. Check the row count before you upload the file again.",
    "Compare the row count in SchemeServe with the expected row count.",
  ],
  download: "Download the lookup files",
  downloadStep: "Download the lookup files. The zip has one CSV file for each lookup, and a list.",
  notProved: "Nobody tested the upload of the files of Assist in SchemeServe yet.",
  making: "Assist is making the lookup files.",
  failed: "Assist could not make the lookup files. Try again. If it fails again, load the bundle again.",
  notLoaded: (schemeName: string, bundleId: string) => `The bundle of ${schemeName} (${bundleId}) is no longer loaded. To download the lookup files, load that bundle again, map it, and build the proposal.`,
  // The checks of a file, for the list.
  quoted: (count: number) =>
    `${count === 1 ? "1 value has" : `${rowsText(count)} values have`} quotes, because of a comma, a quote, or a line break in the value. After the upload, check that SchemeServe kept ${count === 1 ? "this value" : "these values"}.`,
  short: (count: number) => `${count === 1 ? "1 row has" : `${rowsText(count)} rows have`} fewer values than columns. SchemeServe can drop such a row, with no error.`,
  listName: "lookup-files.txt",
  zipName: (environment: string, bundleId: string) => `lookup-files-${environment}-${bundleId.replace(/[^A-Za-z0-9_-]/g, "_")}.zip`,
} as const;

type FileItem = { lookup: ManualLookup; fileName: string; count: LookupCsvCount };

// The list in the zip.
function listText(items: readonly FileItem[], environment: string): string {
  const lines = [LOOKUP_FILES_TEXT.title(items.length), "", LOOKUP_FILES_TEXT.why(items.length), "", ...LOOKUP_FILES_TEXT.steps(items.length, environment).map((step, at) => `${at + 1}. ${step}`), "", LOOKUP_FILES_TEXT.notProved];
  for (const { lookup, fileName, count } of items) {
    lines.push("", fileName, `  Lookup: ${lookup.name}`, `  Id on ${environment}: ${lookup.targetId}`, `  ${LOOKUP_FILES_TEXT.expected(lookup)}`, `  ${usedByText(lookup.uses)}`);
    if (count.quoted > 0) lines.push(`  Check: ${LOOKUP_FILES_TEXT.quoted(count.quoted)}`);
    if (count.short > 0) lines.push(`  Check: ${LOOKUP_FILES_TEXT.short(count.short)}`);
  }
  return `${lines.join("\r\n")}\r\n`;
}

// The files, one lookup at a time. The list comes last, because it says what each file holds.
function* filesOf(lookups: readonly ManualLookup[], records: readonly BundleRecord[], environment: string): Generator<PieceFile> {
  const items: FileItem[] = [];
  for (const lookup of lookups) {
    const own = records.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === lookup.sourceId);
    const item: FileItem = { lookup, fileName: lookupFileName(lookup), count: { rows: 0, quoted: 0, short: 0 } };
    yield { name: item.fileName, pieces: lookupCsvPieces(lookup.columns, own, item.count) };
    // The person must not get a file with another number of rows than the page says.
    if (item.count.rows !== lookup.rows) throw new Error("A lookup file does not have each row of the bundle.");
    items.push(item);
  }
  yield { name: LOOKUP_FILES_TEXT.listName, pieces: [new TextEncoder().encode(listText(items, environment))] };
}

export const lookupFilesZip = (lookups: readonly ManualLookup[], records: readonly BundleRecord[], environment: string): Promise<Uint8Array> => zipPieces(filesOf(lookups, records, environment));

// The part of the result file (.md).
export function manualLookupLines(lookups: readonly ManualLookup[], environment: string): string[] {
  if (lookups.length === 0) return [];
  return [
    `## ${LOOKUP_FILES_TEXT.title(lookups.length)}`,
    "",
    LOOKUP_FILES_TEXT.why(lookups.length),
    "",
    ...[LOOKUP_FILES_TEXT.downloadStep, ...LOOKUP_FILES_TEXT.steps(lookups.length, environment)].map((step, at) => `${at + 1}. ${step}`),
    "",
    LOOKUP_FILES_TEXT.notProved,
    "",
    ...lookups.map((lookup) => `- ${lookup.name.replace(/\r?\n/g, " ")} (id ${lookup.targetId} on ${environment}; ${lookupSizeText(lookup)}). ${LOOKUP_FILES_TEXT.expected(lookup)} ${usedByText(lookup.uses)}`),
  ];
}
