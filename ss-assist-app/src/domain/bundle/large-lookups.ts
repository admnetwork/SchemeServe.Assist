import type { ImportMap } from "./import-map";
import type { ReviewedMapping } from "./mapping";
import type { BundleRecord, Manifest, SourceId } from "./types";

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

// A lookup that the import creates empty for its size. uses: the labels of the rules, the questions, and the ratings that use it.
export type LargeLookup = { key: string; name: string; rows: number; bytes: number; uses: string[] };
// A lookup that the person uploads by hand.
// - rows: the rows of the bundle. Absent when the batches of the lookup are not loaded.
// - rowsNow: the rows on the target at the last read. Absent when Assist does not know the count.
// - notLoaded: the batches to load for its rows.
export type ManualLookup = Omit<LargeLookup, "rows"> & { rows?: number; sourceId: ReviewedMapping["sourceId"]; targetId: number; columns: readonly unknown[]; rowsNow?: number; notLoaded?: readonly string[] };

export const largeLookupOf = ({ key, name, sourceId, rowCount = 0, tooLarge, uses }: ReviewedMapping): LargeLookup => ({ key, name: name || String(sourceId), rows: rowCount, bytes: tooLarge?.bytes ?? 0, uses: uses.map(({ label }) => label) });

// The batches of each held lookup that has a batch that is not loaded, when the batches together are over the limit. The
// manifest gives no size for one lookup, so a lookup of this list can also be a small one in a large batch.
export function largeLookupsNotLoaded(manifest: Manifest, records: readonly BundleRecord[], max: number): Map<SourceId, string[]> {
  const idText = (sourceId: SourceId) => JSON.stringify(sourceId);
  const partText = (unit: { sourceId: SourceId; part?: number }) => JSON.stringify([unit.sourceId, unit.part ?? 0]);
  const loaded = new Set(records.filter(({ unit }) => unit.kind === "lookup").map(({ unit }) => partText(unit)));
  const sizes = new Map(manifest.batches.map(({ file, bytes }) => [file, bytes]));
  const found = new Map<string, { sourceId: SourceId; files: Set<string>; isAway: boolean }>();
  for (const unit of manifest.units) {
    if (unit.kind !== "lookup") continue;
    const item = found.get(idText(unit.sourceId)) ?? { sourceId: unit.sourceId, files: new Set<string>(), isAway: false };
    item.files.add(unit.batch);
    item.isAway ||= !loaded.has(partText(unit));
    found.set(idText(unit.sourceId), item);
  }
  const large = [...found.values()].filter(({ files, isAway }) => isAway && [...files].reduce((sum, file) => sum + (sizes.get(file) ?? 0), 0) > max);
  return new Map(large.map(({ sourceId, files }) => [sourceId, [...files]]));
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// The target lookup that must have the rows of a large lookup: the one that an import created for it, or the one of the
// target with its name that the import uses. An earlier create can give an error and still make the lookup, and an import map
// can be lost, so a lookup of the same name counts too. A lookup that the person emptied, or mapped to another one, has none.
function targetOfLarge({ key, name, state, target, candidates, choice }: ReviewedMapping, map: ImportMap | undefined): number | undefined {
  if (choice?.kind === "create" && choice.empty) return undefined;
  const entry = map?.entries.find((item) => item.key === key);
  if (choice?.kind === "use" && !sameName(choice.target.name, name) && choice.target.id !== (entry?.how === "created" ? entry.targetId : undefined)) return undefined;
  if (entry?.how === "created") return entry.targetId;
  if (entry) return [...(target ? [target] : []), ...candidates].some((item) => item.id === entry.targetId && sameName(item.name, name)) ? entry.targetId : undefined;
  return state === "matched" && target && sameName(target.name, name) ? target.id : undefined;
}

// The large lookups on the target that do not have the row count of the bundle, or whose count Assist does not know. The list
// is here again in a later session. When the batches of a lookup are not loaded, the count of the bundle is not known, so only
// a lookup of the import map with no row, or with an unknown count, is in the list.
export function manualLookupsOf(mappings: readonly ReviewedMapping[], map: ImportMap | undefined, rowsNow: (targetId: number) => number | undefined): ManualLookup[] {
  return mappings.flatMap((mapping): ManualLookup[] => {
    if (!mapping.tooLarge && !mapping.notLoaded) return [];
    const targetId = targetOfLarge(mapping, map);
    if (targetId === undefined) return [];
    const now = rowsNow(targetId);
    const { rows, ...lookup } = largeLookupOf(mapping);
    const found = { ...lookup, sourceId: mapping.sourceId, targetId, columns: mapping.columns ?? [], ...(now === undefined ? {} : { rowsNow: now }) };
    if (mapping.notLoaded) return map?.entries.some(({ key }) => key === mapping.key) && !now ? [{ ...found, notLoaded: mapping.notLoaded }] : [];
    return now === rows ? [] : [{ ...found, rows }];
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
