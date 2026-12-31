import { and } from "../../domain/bundle/import-plan";
import { lookupSizeText, usedByText, type ManualLookup } from "../../domain/bundle/large-lookups";
import { lookupCsvPieces, lookupFileName, type LookupCsvCount } from "../../domain/bundle/lookup-csv";
import type { BundleRecord } from "../../domain/bundle/types";
import { zipStream, type ZipEntry } from "../../domain/bundle/zip";

// The lookups that the person uploads by hand after an import (slice 19 Task 28): their words, and the zip with one CSV file
// for each lookup and a list. The result page, the result file, and the list have the same words.
// Assist makes the zip from the loaded bundle when the person asks for it, and keeps no copy.

const rowsText = (rows: number) => rows.toLocaleString("en-GB");

type Counts = Pick<ManualLookup, "rows" | "rowsNow">;

export const LOOKUP_FILES_TEXT = {
  // With a count that is not known, Assist does not say that the upload is necessary.
  title: (lookups: readonly Counts[]) => {
    const isKnown = lookups.every(({ rowsNow }) => rowsNow !== undefined);
    if (lookups.length === 1) return isKnown ? "This lookup needs a manual upload" : "Check if this lookup needs a manual upload";
    return `${isKnown ? "These" : "Check if these"} ${lookups.length} lookups need a manual upload`;
  },
  why: (count: number) =>
    count === 1
      ? "It is too large for Assist to send. Until all of its rows are there, prices and rule results that use it can be wrong, with no error."
      : "They are too large for Assist to send. Until all of their rows are there, prices and rule results that use them can be wrong, with no error.",
  // The rows that are on the target, and the rows of the bundle.
  counts: ({ rows, rowsNow }: Counts, environment: string) =>
    `${rowsNow === undefined ? `Assist does not know the row count on ${environment}.` : `Rows on ${environment}: ${rowsText(rowsNow)}.`}${rows === undefined ? "" : ` Expected row count: ${rowsText(rows)}.`}`,
  away: ({ notLoaded = [] }: Pick<ManualLookup, "notLoaded">) => (notLoaded.length === 0 ? undefined : `To get its CSV file, load ${and([...notLoaded])} too, and map the bundle again.`),
  steps: (lookups: readonly Counts[], environment: string): readonly string[] => [
    lookups.length === 1 ? `The lookup is on ${environment} already. Add the rows to it. Do not add a new lookup.` : `The lookups are on ${environment} already. Add the rows to them. Do not add new lookups.`,
    ...(lookups.some(({ rowsNow }) => rowsNow !== undefined && rowsNow > 0) ? ["When a lookup has some of its rows, look at it in SchemeServe before you upload its file. An earlier upload can still be in progress, or the rows can be from another file."] : []),
    lookups.length === 1 ? "In SchemeServe, find the lookup by its name and id, and upload its file." : "In SchemeServe, find each lookup by its name and id, and upload its file.",
    "Upload one file at a time.",
    "For a large file, the SchemeServe page can time out or show an error page, such as 520. The upload can still be in progress. Do not upload the file again because of that page. Wait some minutes, then reload the lookup. Use the row count to see if the upload worked.",
    "Compare the row count in SchemeServe with the expected row count.",
  ],
  download: "Download the lookup files",
  downloadStep: "Download the lookup files. The zip has one CSV file for each lookup, and a list.",
  // Nic uploaded a file of 2,548,474 rows on dev on 2026-12-31, and the row count was right. Nobody compared the values.
  valuesNote: "The right row count does not prove the values. Look at some rows too.",
  making: "Assist is making the lookup files.",
  failed: "Assist could not make the lookup files. Try again. If it fails again, load the bundle again.",
  notLoaded: (schemeName: string, bundleId: string) => `The bundle of ${schemeName} (${bundleId}) is no longer loaded. To download the lookup files, load that bundle again, map it, and build the proposal.`,
  // The checks of a file, for the list.
  quoted: (count: number) =>
    `${count === 1 ? "1 value has" : `${rowsText(count)} values have`} quotes, because of a comma, a quote, or a line break in the value. After the upload, check that SchemeServe kept ${count === 1 ? "this value" : "these values"}.`,
  short: (count: number) => `${count === 1 ? "1 row has" : `${rowsText(count)} rows have`} fewer values than columns. SchemeServe can drop such a row, with no error.`,
  blank: (count: number) => `${count === 1 ? "1 row has only an empty value. The file has \"\" for it" : `${rowsText(count)} rows have only an empty value. The file has "" for each one`}, because SchemeServe can skip a blank line.`,
  listName: "lookup-files.txt",
  zipName: (environment: string, bundleId: string) => `lookup-files-${environment}-${bundleId.replace(/[^A-Za-z0-9_-]/g, "_")}.zip`,
} as const;

type FileItem = { lookup: ManualLookup; fileName: string; count: LookupCsvCount };

// Assist can make the file only when the batches of the lookup are loaded.
export const hasFile = ({ notLoaded }: Pick<ManualLookup, "notLoaded">): boolean => notLoaded === undefined;

// What a line says of one lookup, after its name.
export const lookupLine = (lookup: ManualLookup, environment: string, mostUses?: number): string =>
  [LOOKUP_FILES_TEXT.counts(lookup, environment), LOOKUP_FILES_TEXT.away(lookup), hasFile(lookup) || lookup.uses.length > 0 ? usedByText(lookup.uses, mostUses) : undefined].filter(Boolean).join(" ");

// The list in the zip.
function listText(items: readonly FileItem[], environment: string): string {
  const own = items.map(({ lookup }) => lookup);
  const lines = [LOOKUP_FILES_TEXT.title(own), "", LOOKUP_FILES_TEXT.why(items.length), "", ...LOOKUP_FILES_TEXT.steps(own, environment).map((step, at) => `${at + 1}. ${step}`), "", LOOKUP_FILES_TEXT.valuesNote];
  for (const { lookup, fileName, count } of items) {
    lines.push("", fileName, `  Lookup: ${lookup.name}`, `  Id on ${environment}: ${lookup.targetId}`, `  ${LOOKUP_FILES_TEXT.counts(lookup, environment)}`, `  ${usedByText(lookup.uses)}`);
    if (count.quoted > 0) lines.push(`  Check: ${LOOKUP_FILES_TEXT.quoted(count.quoted)}`);
    if (count.blank > 0) lines.push(`  Check: ${LOOKUP_FILES_TEXT.blank(count.blank)}`);
    if (count.short > 0) lines.push(`  Check: ${LOOKUP_FILES_TEXT.short(count.short)}`);
  }
  return `${lines.join("\r\n")}\r\n`;
}

// The files, one lookup at a time. The list comes last, because it says what each file holds.
function* filesOf(lookups: readonly ManualLookup[], records: readonly BundleRecord[], environment: string): Generator<ZipEntry> {
  const items: FileItem[] = [];
  for (const lookup of lookups.filter(hasFile)) {
    const own = records.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === lookup.sourceId);
    const item: FileItem = { lookup, fileName: lookupFileName(lookup), count: { rows: 0, quoted: 0, blank: 0, short: 0 } };
    yield { name: item.fileName, pieces: lookupCsvPieces(lookup.columns, own, item.count) };
    // The person must not get a file with another number of rows than the page says.
    if (item.count.rows !== lookup.rows) throw new Error("A lookup file does not have each row of the bundle.");
    items.push(item);
  }
  yield { name: LOOKUP_FILES_TEXT.listName, pieces: [new TextEncoder().encode(listText(items, environment))] };
}

export const lookupFilesZip = (lookups: readonly ManualLookup[], records: readonly BundleRecord[], environment: string): Promise<Blob> => zipStream(filesOf(lookups, records, environment));

// The steps on the page and in the result file. With no file to give, the first step goes.
export const uploadSteps = (lookups: readonly ManualLookup[], environment: string): string[] => [...(lookups.some(hasFile) ? [LOOKUP_FILES_TEXT.downloadStep] : []), ...LOOKUP_FILES_TEXT.steps(lookups, environment)];

// The part of the result file (.md).
export function manualLookupLines(lookups: readonly ManualLookup[], environment: string): string[] {
  if (lookups.length === 0) return [];
  return [
    `## ${LOOKUP_FILES_TEXT.title(lookups)}`,
    "",
    LOOKUP_FILES_TEXT.why(lookups.length),
    "",
    ...uploadSteps(lookups, environment).map((step, at) => `${at + 1}. ${step}`),
    "",
    LOOKUP_FILES_TEXT.valuesNote,
    "",
    ...lookups.map((lookup) => `- ${lookup.name.replace(/\r?\n/g, " ")} (id ${lookup.targetId} on ${environment}${lookup.rows === undefined ? "" : `; ${lookupSizeText({ rows: lookup.rows, bytes: lookup.bytes })}`}). ${lookupLine(lookup, environment)}`),
  ];
}
