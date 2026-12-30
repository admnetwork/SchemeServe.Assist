import { batchRecord, encodeBatchFile, type BatchInput } from "./manifest";
import { QUESTION_SET_BATCH } from "./question-set";
import { type BatchLimits, type BundleRecord, type ManifestBatch, type SourceId } from "./types";

export type { BatchLimits };

// The split of a cut into batches. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 5.
// Spec: "Cuts and batches". The code is pure.
//
// - The batches go in the order of import: lookups, endorsements, templates, the question set, rules, then ratings.
//   Templates come before the question set and the rules, because both name templates (Task 13). Import creates each
//   template before it maps the template ids in the set and the rules (Task 14). Ratings come last (slice 12), because
//   a rating names lookups and risk groups, and import posts it after Publish.
// - Each kind fills its batches in the order of its units. A batch closes when the next unit would take it over the
//   byte limit, or, for rules, over the rule limit. So a unit larger than the byte limit alone gets its own batch.
//   A rating never splits, because a post holds the whole rating. So a rating over the byte limit gets its own batch,
//   and that batch is over the limit (batchOverLimit).
//   The size of a template counts its file as the base64 text in the record, a third larger than the bytes.
// - The question set never splits, because SchemeServe saves the whole set at once
//   (`POST /questionsets/scheme/{id}/`, QuestionSetsController.cs:164). Its one batch can be over the byte limit.
// - A lookup with more rows than the row limit, or larger than the byte limit alone, splits into parts. Each part holds
//   the same fields and slots as the lookup, and a run of its rows. The parts in order join back to the lookup.
// - The name of a batch file is the kind and a number from 1: `lookups-1.json`, `endorsements-1.json`,
//   `templates-1.json`, `question-set-1.json`, `rules-1.json`, `rules-2.json`. The same cut and limits give the same
//   names.
// - A batch depends on each other batch that holds a lookup, an endorsement, a template, or a risk group that its
//   records name. A rule names a template by a slot, or by DocumentName (RuleItem.templates).
//   A batch that holds a later part of a lookup depends on the batches of the earlier parts. Each such batch is
//   earlier in the list, so a batch never depends on a later batch. A need on a later batch, other than the later parts
//   of the record's own lookup, throws BatchOrderError.
// - The parts of one lookup are one group: import must load every batch that holds a part of it in the same import,
//   because `POST /datalookups` creates the lookup from one body (DataLookupsApi/DAL/DataLookupData.cs:48-58). The
//   units' `part` and `parts` name the group. dependsOn alone does not say that a batch must come with a later one.
// Splitting changes no body and no slot of a whole unit.

// The working defaults, until Nic measures the largest real scheme (plan, "Decisions at approval", 1).
// The row limit is the largest page of rows that Core gives (DataLookupsApi/Models/DataLookupPageOptions.cs:9).
export const DEFAULT_BATCH_LIMITS: BatchLimits = { maxRules: 500, maxBytes: 20 * 1024 * 1024, maxLookupRows: 250000 };

// The smallest byte limit. An empty batch file holds the format, the bundle id (a UUID of 36 characters), and the file
// name, about 130 bytes, so a batch file with no record never exceeds this limit.
export const MIN_BATCH_BYTES = 1024;

export function isBatchLimits(limits: BatchLimits): boolean {
  const whole = (value: number) => Number.isSafeInteger(value) && value >= 1;
  return whole(limits.maxRules) && whole(limits.maxBytes) && limits.maxBytes >= MIN_BATCH_BYTES && whole(limits.maxLookupRows);
}

// A record that needs an item that only a later batch holds. planBatches never makes such a plan from the records of
// an export, so this is a fault in the records.
export class BatchOrderError extends Error {
  constructor(
    readonly file: string,
    readonly dependsOn: string,
  ) {
    super("A batch needs an item that only a later batch holds.");
    this.name = "BatchOrderError";
  }
}

// True when the batch file is larger than the byte limit, or holds more rules than the rule limit.
export function batchOverLimit(batch: Pick<ManifestBatch, "bytes" | "kinds" | "unitCount">, limits: BatchLimits): boolean {
  return batch.bytes > limits.maxBytes || (batch.kinds.includes("rules") && batch.unitCount > limits.maxRules);
}

// A rule with the endorsements that it names by identifier, and the templates that it names by DocumentName. Lookups,
// risk groups, and templates by id come from its slots.
export type RuleItem = { record: BundleRecord; endorsements: readonly SourceId[]; templates?: readonly SourceId[] };

export type BatchPlanInput = {
  bundleId: string;
  limits: BatchLimits;
  // Each lookup whole. A lookup body holds `rows`, an array.
  lookups: readonly BundleRecord[];
  endorsements: readonly BundleRecord[];
  // Each template whole, with its file. None when the cut has no templates.
  templates?: readonly BundleRecord[];
  // The records of the question set, with the risk groups that it holds. None when the cut has no question set.
  questionSet?: { records: readonly BundleRecord[]; riskGroups: readonly SourceId[] };
  rules: readonly RuleItem[];
  // Slice 12 Task 1: each rating whole. None when the cut has no ratings.
  ratings?: readonly BundleRecord[];
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idKey(kind: string, sourceId: SourceId): string {
  return JSON.stringify([kind, typeof sourceId, sourceId]);
}

// The count of UTF-8 bytes of the text, the same as TextEncoder gives, with no copy of the text.
function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

// The bytes of a value in JSON, as an item of an array. JSON writes undefined in an array as null.
function jsonBytes(value: unknown): number {
  return utf8Length(JSON.stringify(value) ?? "null");
}

// The bytes of one record in a batch file.
function recordBytes(record: BundleRecord): number {
  return jsonBytes(batchRecord(record));
}

// The bytes of a batch file with no record. Each record adds its own bytes, and a comma after the first.
function emptyBatchBytes(bundleId: string, file: string): number {
  return encodeBatchFile(bundleId, file, []).byteLength;
}

type Sized = { record: BundleRecord; bytes: number };

// Fill the batches of one kind in the order of the units. The sizes are exact: JSON.stringify of the batch file gives
// the empty batch, plus each record, plus a comma between two records.
function fill(prefix: string, units: readonly Sized[], bundleId: string, maxBytes: number, maxUnits: number): BatchInput[] {
  const batches: (BatchInput & { bytes: number })[] = [];
  let current: (BatchInput & { bytes: number }) | undefined;
  for (const { record, bytes } of units) {
    if (current && (current.records.length + 1 > maxUnits || current.bytes + 1 + bytes > maxBytes)) current = undefined;
    if (!current) {
      const file = `${prefix}-${batches.length + 1}.json`;
      current = { file, dependsOn: [], records: [], bytes: emptyBatchBytes(bundleId, file) };
      batches.push(current);
      current.bytes += bytes;
    } else current.bytes += 1 + bytes;
    current.records.push(record);
  }
  return batches.map(({ file, dependsOn, records }) => ({ file, dependsOn, records }));
}

// The rows of a lookup body, or undefined when the body has no rows array.
function rowsOf(record: BundleRecord): unknown[] | undefined {
  return isObject(record.body) && Array.isArray(record.body.rows) ? record.body.rows : undefined;
}

// The record of one part: the same slots and fields as the lookup, with a run of its rows.
function partRecord(record: BundleRecord, rows: unknown[], part: number, parts: number): BundleRecord {
  return {
    unit: { kind: record.unit.kind, sourceId: record.unit.sourceId, part, parts },
    sourceIds: record.sourceIds,
    body: { ...(record.body as Json), rows },
  };
}

// The lookup whole when it fits the limits, else its parts. Each part holds at most the row limit, and fits the byte
// limit alone in a batch, unless one row alone does not fit. `lastFile` is the largest number that a lookup batch file
// can have, so that the size uses the longest file name.
function splitLookup(record: BundleRecord, bundleId: string, limits: BatchLimits, lastFile: number): Sized[] {
  const rows = rowsOf(record);
  if (rows === undefined) return [{ record, bytes: recordBytes(record) }];
  const rowBytes = rows.map(jsonBytes);
  const rowTotal = rowBytes.reduce((sum, bytes) => sum + bytes, 0) + Math.max(0, rows.length - 1);
  // The longest file name and part numbers that this lookup can have, so that a part never grows past the limit when
  // it gets its real name and numbers.
  const envelope = emptyBatchBytes(bundleId, `lookups-${lastFile}.json`);
  const header = recordBytes(partRecord(record, [], rows.length, rows.length));
  const wholeBytes = recordBytes({ ...record, body: { ...(record.body as Json), rows: [] } }) + rowTotal;
  if (rows.length <= limits.maxLookupRows && envelope + wholeBytes <= limits.maxBytes) return [{ record, bytes: wholeBytes }];

  // The runs of rows: a run closes when the next row would take the part over the row limit or the byte limit.
  const runs: [number, number][] = [];
  let start = 0;
  let size = envelope + header;
  for (let index = 0; index < rows.length; index += 1) {
    const count = index - start;
    const added = (count === 0 ? 0 : 1) + rowBytes[index];
    if (count > 0 && (count + 1 > limits.maxLookupRows || size + added > limits.maxBytes)) {
      runs.push([start, index]);
      start = index;
      size = envelope + header + rowBytes[index];
    } else size += added;
  }
  runs.push([start, rows.length]);
  return runs.map(([from, to], part) => {
    const partial = partRecord(record, rows.slice(from, to), part, runs.length);
    const bytes = recordBytes({ ...partial, body: { ...(partial.body as Json), rows: [] } }) + rowBytes.slice(from, to).reduce((sum, item) => sum + item, 0) + Math.max(0, to - from - 1);
    return { record: partial, bytes };
  });
}

// The batches of a cut, in the order of import, each with the batches that it depends on.
export function planBatches(input: BatchPlanInput): BatchInput[] {
  const { bundleId, limits } = input;
  // Each lookup gives at most one unit for each row, or one unit when it has no row.
  const lastFile = input.lookups.reduce((sum, record) => sum + Math.max(1, rowsOf(record)?.length ?? 1), 0);
  const lookupUnits = input.lookups.flatMap((record) => splitLookup(record, bundleId, limits, lastFile));
  const sized = (records: readonly BundleRecord[]) => records.map((record) => ({ record, bytes: recordBytes(record) }));

  const lookupBatches = fill("lookups", lookupUnits, bundleId, limits.maxBytes, Number.POSITIVE_INFINITY);
  const endorsementBatches = fill("endorsements", sized(input.endorsements), bundleId, limits.maxBytes, Number.POSITIVE_INFINITY);
  const templateBatches = fill("templates", sized(input.templates ?? []), bundleId, limits.maxBytes, Number.POSITIVE_INFINITY);
  const setBatches: BatchInput[] = input.questionSet ? [{ file: QUESTION_SET_BATCH, dependsOn: [], records: [...input.questionSet.records] }] : [];
  const ruleBatches = fill("rules", sized(input.rules.map(({ record }) => record)), bundleId, limits.maxBytes, limits.maxRules);
  const ratingBatches = fill("ratings", sized(input.ratings ?? []), bundleId, limits.maxBytes, Number.POSITIVE_INFINITY);

  // The batches that hold each item, by kind and source id. A split lookup is in each batch of its parts.
  const holders = new Map<string, string[]>();
  const hold = (key: string, file: string) => {
    const files = holders.get(key) ?? [];
    if (!files.includes(file)) files.push(file);
    holders.set(key, files);
  };
  for (const batch of lookupBatches) for (const { unit } of batch.records) hold(idKey("lookup", unit.sourceId), batch.file);
  for (const batch of endorsementBatches) for (const { unit } of batch.records) hold(idKey("endorsement", unit.sourceId), batch.file);
  for (const batch of templateBatches) for (const { unit } of batch.records) hold(idKey("template", unit.sourceId), batch.file);
  for (const batch of setBatches) for (const id of input.questionSet?.riskGroups ?? []) hold(idKey("risk-group", id), batch.file);

  const namedOf = new Map(input.rules.map(({ record, endorsements, templates }) => [record, { endorsements, templates: templates ?? [] }]));
  const order: BatchInput[] = [...lookupBatches, ...endorsementBatches, ...templateBatches, ...setBatches, ...ruleBatches, ...ratingBatches];
  const indexOf = new Map(order.map((batch, index) => [batch.file, index]));
  return order.map((batch, index) => {
    // Each need, with true when a later batch may hold it: the later parts of the record's own lookup.
    const needs = new Map<string, boolean>();
    const need = (key: string, ownLookup: boolean) => needs.set(key, (needs.get(key) ?? true) && ownLookup);
    for (const record of batch.records) {
      const own = record.unit.kind === "lookup" ? idKey("lookup", record.unit.sourceId) : undefined;
      for (const slot of record.sourceIds) {
        // The id slot of a template names the template itself, in this batch.
        if (record.unit.kind === "template" && slot.idKind === "template" && slot.sourceId === record.unit.sourceId) continue;
        if (slot.idKind === "lookup" || slot.idKind === "risk-group" || slot.idKind === "template") {
          const key = idKey(slot.idKind, slot.sourceId);
          need(key, key === own);
        }
      }
      const named = namedOf.get(record);
      for (const id of named?.endorsements ?? []) need(idKey("endorsement", id), false);
      for (const id of named?.templates ?? []) need(idKey("template", id), false);
    }
    const dependsOn = new Set<string>();
    for (const [key, laterAllowed] of needs) {
      for (const file of holders.get(key) ?? []) {
        const at = indexOf.get(file) ?? index;
        if (at < index) dependsOn.add(file);
        else if (at > index && !laterAllowed) throw new BatchOrderError(batch.file, file);
      }
    }
    // Keep the order of the batch list.
    return { ...batch, dependsOn: [...dependsOn].sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0)) };
  });
}

export type JoinResult = { ok: true; body: unknown } | { ok: false };

// Join the parts of one lookup back to its body: the fields of part 0, with the rows of each part in order. It refuses
// parts of more than one unit, a missing or repeated part, a part count that differs, and parts whose other fields
// differ. Import uses it before it creates the lookup.
export function joinLookupParts(records: readonly BundleRecord[]): JoinResult {
  if (records.length === 0) return { ok: false };
  const [first] = records;
  const count = first.unit.parts;
  if (count === undefined || records.length !== count) return { ok: false };
  const sorted = [...records].sort((a, b) => (a.unit.part ?? -1) - (b.unit.part ?? -1));
  const { rows: _rows, ...fields } = (isObject(first.body) ? first.body : {}) as Json;
  const fieldText = JSON.stringify(fields);
  const rows: unknown[] = [];
  for (const [index, record] of sorted.entries()) {
    const { unit } = record;
    if (unit.kind !== first.unit.kind || unit.sourceId !== first.unit.sourceId || unit.part !== index || unit.parts !== count) return { ok: false };
    const partRows = rowsOf(record);
    if (partRows === undefined) return { ok: false };
    const { rows: _partRows, ...partFields } = record.body as Json;
    if (JSON.stringify(partFields) !== fieldText) return { ok: false };
    // One push for each row. A spread of a full part into push() passes too many arguments and throws RangeError.
    for (const row of partRows) rows.push(row);
  }
  // Keep the order of the fields of the body, with rows in its place.
  return { ok: true, body: { ...(sorted[0].body as Json), rows } };
}
