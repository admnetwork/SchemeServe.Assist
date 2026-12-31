import type { ImportMap } from "./import-map";
import type { ReviewedMapping } from "./mapping";
import type { BundleRecord } from "./types";

// The lookups that are too large for the import to send (slice 19 Task 28). Nic, 2026-12-31: "drop on an import anything too
// big that we know is going to 500". The import creates such a lookup empty, with its columns, so that the rules, the
// questions, and the ratings that name it get a target id. The person uploads its rows in SchemeServe.
// buildMappings measures each held lookup one time and marks the large ones (Mapping.tooLarge). The review, the plan, and the
// run all read that mark, so they always agree. The code is pure.

// The largest create body of a lookup that Assist sends. DataLookupsApi sets no request size limit, so the server default of
// about 30 MB applies. The route from an uploaded file gave a 500 for each larger lookup (docs/core-issues/r28).
export const LOOKUP_POST_MAX_BYTES = 25 * 1024 * 1024;

// The rows that one step changes to text. So a lookup of 122 MB never has a second copy in memory.
export const LOOKUP_ROWS_STEP = 5000;

type Json = Record<string, unknown>;
const bodyOf = ({ body }: BundleRecord): Json => (typeof body === "object" && body !== null ? (body as Json) : {});
const rowsOf = (record: BundleRecord): readonly unknown[] => {
  const { rows } = bodyOf(record);
  return Array.isArray(rows) ? rows : [];
};

// The records of one lookup in the order of its parts.
export const inPartOrder = (records: readonly BundleRecord[]): BundleRecord[] => [...records].sort((a, b) => (a.unit.part ?? 0) - (b.unit.part ?? 0));

// The rows of the parts, in runs of LOOKUP_ROWS_STEP at most.
export function* rowRuns(records: readonly BundleRecord[]): Generator<readonly unknown[]> {
  for (const record of inPartOrder(records)) {
    const rows = rowsOf(record);
    for (let at = 0; at < rows.length; at += LOOKUP_ROWS_STEP) yield rows.slice(at, at + LOOKUP_ROWS_STEP);
  }
}

// The UTF-8 bytes of the create body of one lookup, with the rows of all of its parts.
export function lookupCreateBytes(records: readonly BundleRecord[]): number {
  const encoder = new TextEncoder();
  const bytesOf = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
  const [first] = inPartOrder(records);
  if (!first) return 0;
  const { displayName, organiseDirectory, columns } = bodyOf(first);
  let bytes = bytesOf({
    displayName: typeof displayName === "string" ? displayName : String(first.unit.sourceId),
    organiseDirectory: typeof organiseDirectory === "string" ? organiseDirectory : null,
    columns: Array.isArray(columns) ? columns : [],
    rows: [],
  });
  let isFirst = true;
  for (const rows of rowRuns(records)) {
    // The text of a run has two brackets that the body does not have. A comma joins two runs.
    bytes += bytesOf(rows) - 2 + (isFirst ? 0 : 1);
    isFirst = false;
  }
  return bytes;
}

// A lookup that the person uploads by hand. uses: the labels of the rules, the questions, and the ratings that use it.
export type LargeLookup = { key: string; name: string; rows: number; bytes: number; uses: string[] };
// rowsNow: the rows on the target at the last read. Absent when Assist did not read them.
export type ManualLookup = LargeLookup & { sourceId: ReviewedMapping["sourceId"]; targetId: number; columns: readonly unknown[]; rowsNow?: number };

export const largeLookupOf = ({ key, name, sourceId, rowCount = 0, tooLarge, uses }: ReviewedMapping): LargeLookup => ({ key, name: name || String(sourceId), rows: rowCount, bytes: tooLarge?.bytes ?? 0, uses: uses.map(({ label }) => label) });

// The lookups that the import created empty for their size, and that do not have all of their rows yet. The import map says
// what an import created, so the list is here again in a later session. A lookup that the person chose to create empty, and
// one that was on the target before, are not in it.
export function manualLookupsOf(mappings: readonly ReviewedMapping[], map: ImportMap | undefined, rowsNow: (targetId: number) => number | undefined): ManualLookup[] {
  const created = new Map(map?.entries.filter(({ idKind, how }) => idKind === "lookup" && how === "created").map(({ key, targetId }) => [key, targetId]));
  return mappings.flatMap((mapping) => {
    const targetId = created.get(mapping.key);
    if (targetId === undefined || !mapping.tooLarge || (mapping.choice?.kind === "create" && mapping.choice.empty)) return [];
    const now = rowsNow(targetId);
    if (now !== undefined && now === mapping.rowCount) return [];
    return [{ ...largeLookupOf(mapping), sourceId: mapping.sourceId, targetId, columns: mapping.columns ?? [], ...(now === undefined ? {} : { rowsNow: now }) }];
  });
}

const count = (value: number, one: string, many: string) => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;

// "2,500,000 rows, 122.0 MB".
export const lookupSizeText = ({ rows, bytes }: Pick<LargeLookup, "rows" | "bytes">): string => `${count(rows, "row", "rows")}, ${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function usedByText(uses: readonly string[], most = Infinity): string {
  if (uses.length === 0) return "No unit of the bundle uses it.";
  return `Used by ${uses.slice(0, most).join(", ")}${uses.length > most ? `, and ${uses.length - most} more` : ""}.`;
}

// Before Confirm.
export const LARGE_LOOKUP_TEXT = {
  plan: (lookup: Pick<LargeLookup, "rows" | "bytes">) =>
    `This lookup is too large for Assist to send (${lookupSizeText(lookup)}). Assist creates it empty, with its columns. After the import, upload its rows in SchemeServe. Until then, prices and rule results that use it can be wrong, with no error.`,
  finding: (lookup: LargeLookup) => `Lookup ${lookup.name} (${lookupSizeText(lookup)}): Assist creates it empty, and you upload its rows in SchemeServe after the import. ${usedByText(lookup.uses, 10)}`,
  beforeConfirm: (lookups: readonly LargeLookup[]) => {
    const names = lookups.map((lookup) => `${lookup.name} (${lookupSizeText(lookup)})`).join("; ");
    return lookups.length === 1
      ? `1 lookup is too large for Assist to send: ${names}. Assist creates it empty and runs the rest of the import. After the import, upload its rows in SchemeServe. Until then, prices and rule results that use it can be wrong, with no error.`
      : `${lookups.length} lookups are too large for Assist to send: ${names}. Assist creates them empty and runs the rest of the import. After the import, upload their rows in SchemeServe. Until then, prices and rule results that use them can be wrong, with no error.`;
  },
} as const;
