import { sha256Hex } from "./hash";
import { isSchemeField, isSchemeSetting, SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { slotProblems } from "./slots";
import {
  BUNDLE_FORMAT,
  KIND_OF_UNIT,
  MANIFEST_FILE,
  SCHEME_LEFT_OUT_CODES,
  unitKeyOf,
  unitKeyText,
  type BatchFile,
  type BatchLimits,
  type BundleCut,
  type BundleFiles,
  type BundleFrom,
  type BundleKind,
  type BundleProblem,
  type BundleInsurer,
  type BundleRecord,
  type BundleScheme,
  type BundleSource,
  type BuiltOrigin,
  type CutItem,
  type Manifest,
  type ManifestBatch,
  type ManifestRating,
  type ManifestUnit,
  type NamedSourceId,
  type Reference,
  type SchemeField,
  type SchemeLeftOut,
  type SchemeSetting,
  type SourceIdSlot,
  type UnitInTwoBatches,
  type LookupSources,
  type UnitKey,
  type Unmoved,
} from "./types";

export { MANIFEST_FILE };

// One batch before export writes it: its file name, the batches it depends on, and its records.
export type BatchInput = { file: string; dependsOn: string[]; records: BundleRecord[] };

export type BuildManifestInput = BundleFrom & {
  bundleId: string;
  scheme: BundleScheme;
  cut: BundleCut;
  batches: BatchInput[];
  references: Reference[];
  unmoved: Unmoved[];
  // The limits that split the batches. The manifest records them.
  limits?: BatchLimits;
  // Slice 10 Task 17: the lookups that a rating names or that the person picked.
  lookupSources?: LookupSources;
  // Slice 12 Task 1: the manifest entry of each rating. None or empty when the bundle has no ratings.
  ratings?: ManifestRating[];
};

// `files` holds the manifest first, then each batch file in order. It keeps the bytes of the manifest only. It makes
// the bytes of a batch file again from the records each time a caller asks for them, so the bytes of every batch are
// not in memory at once. JSON.stringify gives the same text for the same records, so the bytes match the hash in the
// manifest while no one changes the records. A caller that gives the bytes to a person checks the hash again
// (bundleDownloads in shape.ts).
export type BuildManifestResult =
  | { ok: true; manifest: Manifest; files: BundleFiles }
  | { ok: false; problems: BundleProblem[] };

const encoder = new TextEncoder();

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

function unitGroupKey({ kind, sourceId }: UnitKey): string {
  return JSON.stringify([kind, typeof sourceId, sourceId]);
}

function isPartCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

// A unit-parts problem for each unit whose parts are not a set of parts 0 to n-1 with one part count n: a missing part,
// a part past the count, parts that do not agree on the count, a part with no count, a count with no part, or the
// same unit with and without a part. A part that comes twice is a unit-in-two-batches problem, not this one.
// buildManifest runs it on the records, and checkBundle runs it on the manifest units and the batch-file units together.
export function partProblems(units: readonly UnitKey[]): BundleProblem[] {
  const groups = new Map<string, { unit: UnitKey; list: UnitKey[] }>();
  for (const unit of units) {
    const key = unitGroupKey(unit);
    const group = groups.get(key);
    if (group) group.list.push(unit);
    else groups.set(key, { unit: { kind: unit.kind, sourceId: unit.sourceId }, list: [unit] });
  }
  const problems: BundleProblem[] = [];
  for (const { unit, list } of groups.values()) {
    const split = list.filter((item) => item.part !== undefined || item.parts !== undefined);
    if (split.length === 0) continue;
    const counts = new Set(split.map((item) => item.parts));
    const [count] = counts;
    const whole = split.length !== list.length;
    const parts = new Set(split.map((item) => item.part));
    const fits =
      !whole &&
      counts.size === 1 &&
      isPartCount(count) &&
      parts.size === count &&
      [...parts].every((part) => part !== undefined && Number.isSafeInteger(part) && part >= 0 && part < count);
    if (!fits) problems.push({ kind: "unit-parts", unit });
  }
  return problems;
}

// Each unit that more than one batch holds, or that one batch holds twice.
export function unitsInTwoBatches(entries: readonly { unit: UnitKey; batch: string }[]): UnitInTwoBatches[] {
  const batchesOf = new Map<string, { unit: UnitKey; batches: string[] }>();
  for (const { unit, batch } of entries) {
    const key = unitKeyText(unit);
    const seen = batchesOf.get(key);
    if (seen) seen.batches.push(batch);
    else batchesOf.set(key, { unit: unitKeyOf(unit), batches: [batch] });
  }
  return [...batchesOf.values()]
    .filter(({ batches }) => batches.length > 1)
    .map(({ unit, batches }) => ({ kind: "unit-in-two-batches" as const, unit, batches }));
}

// Two batches with one file name, a batch with the manifest's file name, a dependency on an unknown batch,
// and a batch that depends on itself or on a later batch. Import runs the batches in their listed order.
export function batchListProblems(batches: readonly { file: string; dependsOn: readonly string[] }[]): BundleProblem[] {
  const problems: BundleProblem[] = [];
  const indexOf = new Map<string, number>();
  batches.forEach(({ file }, index) => {
    if (file === MANIFEST_FILE || indexOf.has(file)) problems.push({ kind: "duplicate-file", file });
    if (!indexOf.has(file)) indexOf.set(file, index);
  });
  batches.forEach(({ file, dependsOn }, index) => {
    for (const dependency of dependsOn) {
      const at = dependency === MANIFEST_FILE ? undefined : indexOf.get(dependency);
      if (at === undefined) problems.push({ kind: "unknown-dependency", file, dependsOn: dependency });
      else if (at >= index) problems.push({ kind: "dependency-order", file, dependsOn: dependency });
    }
  });
  return problems;
}

function structureProblems(batches: readonly BatchInput[]): BundleProblem[] {
  const entries = batches.flatMap(({ file, records }) => records.map(({ unit }) => ({ unit, batch: file })));
  const slots = batches.flatMap(({ file, records }) => slotProblems(file, records));
  return [...batchListProblems(batches), ...unitsInTwoBatches(entries), ...partProblems(entries.map(({ unit }) => unit)), ...slots];
}

// Copy each field by name, so that an extra field of the input, such as a user name, never reaches a file.
function copyNamed({ sourceId, name }: NamedSourceId): NamedSourceId {
  return { sourceId, name };
}

function copySource({ environment, schemeId, schemeName, questionSetVersion, readAt }: BundleSource): BundleSource {
  return { environment, schemeId, schemeName, questionSetVersion, readAt };
}

function copyOrigin({ kind, file, fileKind, schemeName, reference, builtAt, withoutRules, withoutRatings }: BuiltOrigin): BuiltOrigin {
  return { kind, file, fileKind, schemeName, ...(reference === undefined ? {} : { reference: { bundleId: reference.bundleId, schemeId: reference.schemeId } }), builtAt, ...(withoutRules === true ? { withoutRules } : {}), ...(withoutRatings === true ? { withoutRatings } : {}) };
}

function copyFrom(from: BundleFrom): BundleFrom {
  return from.origin ? { origin: copyOrigin(from.origin) } : { source: copySource(from.source) };
}

function copyInsurer(insurer: BundleInsurer): BundleInsurer {
  const { sourceId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration } = insurer;
  return { sourceId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

// Only the fields that the export may write, once by name.
function copyFields(fields: readonly SchemeField[]): SchemeField[] {
  const names = new Set<string>();
  const copied: SchemeField[] = [];
  for (const { name, value } of fields) {
    if (names.has(name) || !isSchemeField(name, value)) continue;
    names.add(name);
    copied.push({ name, value });
  }
  return copied;
}

// Only the settings that the export may write, the first of each key.
function copySettings(settings: readonly SchemeSetting[]): SchemeSetting[] {
  const keys = new Set<string>();
  const copied: SchemeSetting[] = [];
  for (const setting of settings) {
    if (!isSchemeSetting(setting) || keys.has(setting.key)) continue;
    keys.add(setting.key);
    copied.push({ key: setting.key, value: setting.value });
  }
  return copied;
}

// The reason comes from the code, never from the input. An item with an unknown code does not go.
function copyLeftOut(items: readonly SchemeLeftOut[]): SchemeLeftOut[] {
  return items
    .filter(({ code, item }) => (SCHEME_LEFT_OUT_CODES as readonly string[]).includes(code) && (item === "field" || item === "setting"))
    .map(({ item, name, code }) => ({ item, name, code, reason: SCHEME_LEFT_OUT_TEXT[code] }));
}

// Task 10a: copy the secondary category, the fields, the settings, and the left-out items by name. A field that the
// create of a scheme does not take, or whose value has the wrong type, never reaches the manifest.
function copyScheme({ primaryCategory, insurers, templateInsurers, secondaryCategory, fields, settings, leftOut }: BundleScheme): BundleScheme {
  return {
    primaryCategory: copyNamed(primaryCategory),
    insurers: insurers.map(copyInsurer),
    ...(templateInsurers === undefined || templateInsurers.length === 0 ? {} : { templateInsurers: templateInsurers.map(copyInsurer) }),
    ...(secondaryCategory === undefined ? {} : { secondaryCategory: copyNamed(secondaryCategory) }),
    ...(fields === undefined ? {} : { fields: copyFields(fields) }),
    ...(settings === undefined ? {} : { settings: copySettings(settings) }),
    ...(leftOut === undefined ? {} : { leftOut: copyLeftOut(leftOut) }),
  };
}

function copyCut({ kinds, riskGroups, insurers }: BundleCut): BundleCut {
  const items = (list: readonly CutItem[]) => list.map(copyNamed);
  return { kinds: [...kinds], riskGroups: items(riskGroups), insurers: items(insurers) };
}

function copyReference({ kind, sourceId, byName, name, held, reason, code, lookup }: Reference): Reference {
  return {
    kind,
    sourceId,
    ...(byName === true ? { byName } : {}),
    name,
    held,
    ...(reason === undefined ? {} : { reason }),
    ...(code === undefined ? {} : { code }),
    ...(lookup === undefined ? {} : { lookup: { columns: [...lookup.columns], rowCount: lookup.rowCount } }),
  };
}

function copyLookupSources({ ratings, lookups }: LookupSources): LookupSources {
  return { ratings, lookups: lookups.map(({ sourceId, from }) => ({ sourceId, from: [...from] })) };
}

function copyRating(rating: ManifestRating): ManifestRating {
  const { sourceId, insurerId, riskGroupId, recordType, effectiveFromDate, effectiveToDate, tables, rows, expired } = rating;
  return {
    sourceId,
    insurerId,
    riskGroupId,
    recordType,
    ...(effectiveFromDate === undefined ? {} : { effectiveFromDate }),
    ...(effectiveToDate === undefined ? {} : { effectiveToDate }),
    tables,
    rows,
    expired,
  };
}

function copyUnmoved({ kind, sourceId, item, name, reason, code }: Unmoved): Unmoved {
  return {
    kind,
    sourceId,
    ...(item === undefined ? {} : { item }),
    ...(name === undefined ? {} : { name }),
    reason,
    ...(code === undefined ? {} : { code }),
  };
}

function copySlot({ path, idKind, sourceId, name, match, at }: SourceIdSlot): SourceIdSlot {
  return {
    path,
    idKind,
    sourceId,
    ...(name === undefined ? {} : { name }),
    ...(match === undefined ? {} : { match }),
    ...(at === undefined ? {} : { at }),
  };
}

// The kinds of the records, once each, in order.
export function kindsOf(records: readonly { unit: UnitKey }[]): BundleKind[] {
  return [...new Set(records.map(({ unit }) => KIND_OF_UNIT[unit.kind]))];
}

// One record as a batch file holds it: the unit fields and the slot fields by name, and the body without change.
export function batchRecord({ unit, sourceIds, body }: BundleRecord): BundleRecord {
  return { unit: unitKeyOf(unit), sourceIds: sourceIds.map(copySlot), body };
}

// The bytes of one batch file. The records must already be in their batch form (batchRecord).
export function encodeBatchFile(bundleId: string, file: string, records: readonly BundleRecord[]): Uint8Array {
  const batch: BatchFile = { format: BUNDLE_FORMAT, bundleId, file, records: [...records] };
  return encode(batch);
}

function copyLimits({ maxRules, maxBytes, maxLookupRows }: BatchLimits): BatchLimits {
  return { maxRules, maxBytes, maxLookupRows };
}

// The files of a bundle that make each batch file when a caller asks for it. See BuildManifestResult.
class BundleFileSet implements BundleFiles {
  constructor(
    private readonly manifest: Uint8Array,
    private readonly batches: ReadonlyMap<string, () => Uint8Array>,
  ) {}

  get(name: string): Uint8Array | undefined {
    if (name === MANIFEST_FILE) return this.manifest;
    return this.batches.get(name)?.();
  }

  *keys(): Generator<string> {
    yield MANIFEST_FILE;
    yield* this.batches.keys();
  }

  *[Symbol.iterator](): Generator<[string, Uint8Array]> {
    for (const name of this.keys()) {
      const bytes = this.get(name);
      if (bytes) yield [name, bytes];
    }
  }
}

// Build the manifest and the bytes of every file of the bundle.
// It refuses a unit in two batches, each problem that batchListProblems finds, and each text id slot whose text at
// the offset differs from its match. checkBundle runs the same slot check on import.
export async function buildManifest(input: BuildManifestInput): Promise<BuildManifestResult> {
  const problems = structureProblems(input.batches);
  if (problems.length > 0) return { ok: false, problems };

  // Each batch file is made once here for its size and hash, and the bytes are then dropped.
  const batchFiles = new Map<string, () => Uint8Array>();
  const batches: ManifestBatch[] = [];
  const units: ManifestUnit[] = [];
  for (const { file, dependsOn, records } of input.batches) {
    const batchRecords = records.map(batchRecord);
    const bundleId = input.bundleId;
    const bytes = encodeBatchFile(bundleId, file, batchRecords);
    batchFiles.set(file, () => encodeBatchFile(bundleId, file, batchRecords));
    batches.push({
      file,
      kinds: kindsOf(records),
      unitCount: records.length,
      bytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
      dependsOn: [...dependsOn],
    });
    units.push(...records.map(({ unit }) => ({ ...unitKeyOf(unit), batch: file })));
  }

  const manifest: Manifest = {
    format: BUNDLE_FORMAT,
    bundleId: input.bundleId,
    ...copyFrom(input),
    scheme: copyScheme(input.scheme),
    cut: copyCut(input.cut),
    units,
    batches,
    references: input.references.map(copyReference),
    unmoved: input.unmoved.map(copyUnmoved),
    ...(input.limits === undefined ? {} : { limits: copyLimits(input.limits) }),
    ...(input.lookupSources === undefined ? {} : { lookupSources: copyLookupSources(input.lookupSources) }),
    ...(input.ratings === undefined || input.ratings.length === 0 ? {} : { ratings: input.ratings.map(copyRating) }),
  };
  return { ok: true, manifest, files: new BundleFileSet(encode(manifest), batchFiles) };
}
