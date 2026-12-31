import { isEnvironmentName } from "../environments";
import { sha256Hex } from "./hash";
import { batchListProblems, kindsOf, partProblems, unitsInTwoBatches } from "./manifest";
import { isSchemeField, isSchemeSetting, SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { slotProblems } from "./slots";
import {
  BUILT_FILE_KINDS,
  BUNDLE_FORMAT,
  BUNDLE_KINDS,
  ID_KINDS,
  LOOKUP_FROM,
  MANIFEST_FILE,
  REASON_CODES,
  REFERENCE_KINDS,
  SCHEME_LEFT_OUT_CODES,
  UNIT_KINDS,
  UNMOVED_ITEMS,
  unitKeyOf,
  unitKeyText,
  type BatchFile,
  type BundleFiles,
  type BundleProblem,
  type Manifest,
  type UnitKey,
} from "./types";

// The result of the whole-bundle check. `manifest` is present when the manifest is readable.
// The bundle is whole only when `problems` is empty.
export type BundleCheck = { problems: BundleProblem[]; manifest: Manifest | undefined };

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isSourceId(value: unknown): boolean {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
}

function isArrayOf(value: unknown, item: (entry: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.every(item);
}

function isUnitKey(value: unknown): value is UnitKey {
  return (
    isObject(value) &&
    isOneOf(UNIT_KINDS, value.kind) &&
    isSourceId(value.sourceId) &&
    (value.part === undefined || isCount(value.part)) &&
    (value.parts === undefined || isCount(value.parts))
  );
}

function isPositive(value: unknown): boolean {
  return isCount(value) && value >= 1;
}

function isLimits(value: unknown): boolean {
  return isObject(value) && isPositive(value.maxRules) && isPositive(value.maxBytes) && isPositive(value.maxLookupRows);
}

function isFormat(value: unknown): boolean {
  return isObject(value) && value.name === BUNDLE_FORMAT.name && value.version === BUNDLE_FORMAT.version;
}

function isCutItem(value: unknown): boolean {
  return isObject(value) && isSourceId(value.sourceId) && isString(value.name);
}

function isNullableString(value: unknown): boolean {
  return value === null || isString(value);
}

function isInsurer(value: unknown): boolean {
  return (
    isObject(value) &&
    isSourceId(value.sourceId) &&
    isString(value.name) &&
    isString(value.prefix) &&
    isString(value.policyRefPrefix) &&
    isString(value.fullname) &&
    isNullableString(value.regulator) &&
    isNullableString(value.tradeDeclaration)
  );
}

// Task 10a: the secondary category, the fields, the settings, and the left-out items are optional, so that a bundle
// from before Task 10a still loads. A field must be one that the create of a scheme takes, once, with its type.
// A setting must be one that the export may write (isSchemeSetting), once by key. A left-out reason must be the fixed
// text of its code, so that no record text reaches summary.md.
function isSchemeFields(value: unknown): boolean {
  if (!isArrayOf(value, (field) => isObject(field) && isString(field.name) && isSchemeField(field.name, field.value))) return false;
  const names = value.map((field) => (field as Fields).name);
  return new Set(names).size === names.length;
}

function isSchemeSettings(value: unknown): boolean {
  if (!isArrayOf(value, isSchemeSetting)) return false;
  const keys = value.map((setting) => (setting as Fields).key);
  return new Set(keys).size === keys.length;
}

function isScheme(value: unknown): boolean {
  return (
    isObject(value) &&
    isCutItem(value.primaryCategory) &&
    isArrayOf(value.insurers, isInsurer) &&
    (value.templateInsurers === undefined || isArrayOf(value.templateInsurers, isInsurer)) &&
    (value.secondaryCategory === undefined || isCutItem(value.secondaryCategory)) &&
    (value.fields === undefined || isSchemeFields(value.fields)) &&
    (value.settings === undefined || isSchemeSettings(value.settings)) &&
    (value.leftOut === undefined ||
      isArrayOf(
        value.leftOut,
        (item) =>
          isObject(item) &&
          (item.item === "field" || item.item === "setting") &&
          isString(item.name) &&
          isOneOf(SCHEME_LEFT_OUT_CODES, item.code) &&
          item.reason === SCHEME_LEFT_OUT_TEXT[item.code],
      ))
  );
}

function isSlot(value: unknown): boolean {
  return (
    isObject(value) &&
    isString(value.path) &&
    isOneOf(ID_KINDS, value.idKind) &&
    isSourceId(value.sourceId) &&
    (value.name === undefined || isString(value.name)) &&
    ((value.match === undefined && value.at === undefined) ||
      (isString(value.match) && value.match.length > 0 && isCount(value.at)))
  );
}

// Slice 10 Task 17. Each lookup is a lookup id from 1, once, with a known source.
function isLookupSources(value: unknown): boolean {
  if (!isObject(value) || (value.ratings !== "read" && value.ratings !== "unread")) return false;
  if (!isArrayOf(value.lookups, (item) => isObject(item) && typeof item.sourceId === "number" && Number.isSafeInteger(item.sourceId) && item.sourceId > 0 && isArrayOf(item.from, (from) => isOneOf(LOOKUP_FROM, from)))) return false;
  const ids = value.lookups.map((item) => (item as Fields).sourceId);
  return new Set(ids).size === ids.length;
}

// Slice 12 Task 1. Each rating entry has its ids, its record type, its counts, and its expired mark, once for each
// rating. A date is optional.
function isRatings(value: unknown): boolean {
  const isRating = (item: unknown) =>
    isObject(item) &&
    isSourceId(item.sourceId) &&
    isSourceId(item.insurerId) &&
    isSourceId(item.riskGroupId) &&
    isString(item.recordType) &&
    (item.effectiveFromDate === undefined || isString(item.effectiveFromDate)) &&
    (item.effectiveToDate === undefined || isString(item.effectiveToDate)) &&
    isCount(item.tables) &&
    isCount(item.rows) &&
    typeof item.expired === "boolean";
  if (!isArrayOf(value, isRating)) return false;
  const keys = value.map((item) => JSON.stringify([typeof (item as Fields).sourceId, (item as Fields).sourceId]));
  return new Set(keys).size === keys.length;
}

// Slice 12 Task 1. The rating entries and the rating units of the manifest name the same ratings, one to one. A part of a
// rating unit is not possible, because a rating never splits.
function ratingsMatchUnits(manifest: Manifest): boolean {
  const key = (sourceId: unknown) => JSON.stringify([typeof sourceId, sourceId]);
  const units = new Set(manifest.units.filter((unit) => unit.kind === "rating").map((unit) => key(unit.sourceId)));
  const entries = new Set((manifest.ratings ?? []).map((rating) => key(rating.sourceId)));
  return units.size === entries.size && [...units].every((item) => entries.has(item));
}

function isSource(source: unknown): boolean {
  return (
    isObject(source) &&
    isEnvironmentName(source.environment) &&
    isSourceId(source.schemeId) &&
    isString(source.schemeName) &&
    (source.questionSetVersion === "saved" || source.questionSetVersion === "published") &&
    isString(source.readAt)
  );
}

// Slice 11 Task 9. The bundle id of a built bundle is its scheme key in the import map, so the check refuses a blank id.
// A built bundle with the id of its reference bundle would share the import map of that bundle, so the check refuses it.
function isOrigin(origin: unknown, bundleId: unknown): boolean {
  return (
    isString(bundleId) &&
    bundleId.trim() !== "" &&
    isObject(origin) &&
    origin.kind === "built" &&
    isString(origin.file) &&
    origin.file !== "" &&
    isOneOf(BUILT_FILE_KINDS, origin.fileKind) &&
    isString(origin.schemeName) &&
    (origin.reference === undefined ||
      (isObject(origin.reference) && isString(origin.reference.bundleId) && origin.reference.bundleId !== bundleId && isSourceId(origin.reference.schemeId))) &&
    isString(origin.builtAt) &&
    (origin.withoutRules === undefined || origin.withoutRules === true) &&
    (origin.withoutRatings === undefined || origin.withoutRatings === true)
  );
}

function isManifest(value: Fields): value is Manifest {
  const { source, origin, cut } = value;
  return (
    isScheme(value.scheme) &&
    isString(value.bundleId) &&
    // An export has a source, and a built bundle has an origin. No bundle has both.
    (origin === undefined ? isSource(source) : source === undefined && isOrigin(origin, value.bundleId)) &&
    isObject(cut) &&
    isArrayOf(cut.kinds, (kind) => isOneOf(BUNDLE_KINDS, kind)) &&
    isArrayOf(cut.riskGroups, isCutItem) &&
    isArrayOf(cut.insurers, isCutItem) &&
    (value.limits === undefined || isLimits(value.limits)) &&
    (value.lookupSources === undefined || isLookupSources(value.lookupSources)) &&
    (value.ratings === undefined || isRatings(value.ratings)) &&
    isArrayOf(value.units, (unit) => isObject(unit) && isString(unit.batch) && isUnitKey(unit)) &&
    isArrayOf(
      value.batches,
      (batch) =>
        isObject(batch) &&
        isString(batch.file) &&
        isArrayOf(batch.kinds, (kind) => isOneOf(BUNDLE_KINDS, kind)) &&
        isCount(batch.unitCount) &&
        isCount(batch.bytes) &&
        isString(batch.sha256) &&
        isArrayOf(batch.dependsOn, isString),
    ) &&
    isArrayOf(
      value.references,
      (reference) =>
        isObject(reference) &&
        isOneOf(REFERENCE_KINDS, reference.kind) &&
        // A reference by name has no source id. Any other reference has one.
        ((reference.sourceId === null && reference.byName === true) || (isSourceId(reference.sourceId) && reference.byName === undefined)) &&
        isString(reference.name) &&
        typeof reference.held === "boolean" &&
        (reference.reason === undefined || isString(reference.reason)) &&
        (reference.code === undefined || isOneOf(REASON_CODES, reference.code)) &&
        // A reference-only lookup has its columns and its row count (Task 5b).
        (reference.lookup === undefined ||
          (reference.kind === "lookup" && isObject(reference.lookup) && Array.isArray(reference.lookup.columns) && isCount(reference.lookup.rowCount))),
    ) &&
    isArrayOf(
      value.unmoved,
      (item) =>
        isObject(item) &&
        isOneOf(UNIT_KINDS, item.kind) &&
        isSourceId(item.sourceId) &&
        (item.item === undefined || isOneOf(UNMOVED_ITEMS, item.item)) &&
        (item.name === undefined || isString(item.name)) &&
        isString(item.reason) &&
        (item.code === undefined || isOneOf(REASON_CODES, item.code)),
    )
  );
}

function isBatchFile(value: unknown, file: string): value is BatchFile {
  return (
    isObject(value) &&
    isFormat(value.format) &&
    isString(value.bundleId) &&
    value.file === file &&
    isArrayOf(
      value.records,
      (record) =>
        isObject(record) &&
        isUnitKey(record.unit) &&
        "body" in record &&
        isArrayOf(record.sourceIds, isSlot),
    )
  );
}

const decoder = new TextDecoder("utf-8", { fatal: true });

function parseJson(bytes: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(decoder.decode(bytes)) };
  } catch {
    return { ok: false };
  }
}

// Read the manifest. Refuse a format name or version that this code does not know.
function readManifest(files: BundleFiles): { manifest: Manifest } | { problem: BundleProblem } {
  const bytes = files.get(MANIFEST_FILE);
  if (!bytes) return { problem: { kind: "missing-file", file: MANIFEST_FILE } };
  const parsed = parseJson(bytes);
  if (!parsed.ok || !isObject(parsed.value)) return { problem: { kind: "malformed-manifest" } };
  if (!isFormat(parsed.value.format)) return { problem: { kind: "unknown-format" } };
  if (!isManifest(parsed.value) || !ratingsMatchUnits(parsed.value)) return { problem: { kind: "malformed-manifest" } };
  return { manifest: parsed.value };
}

// Check one batch file against its manifest entry. Give the units that it holds when it is whole.
async function readBatch(
  manifest: Manifest,
  entry: Manifest["batches"][number],
  files: BundleFiles,
): Promise<{ units: UnitKey[]; mismatch: BundleProblem[] } | { problem: BundleProblem }> {
  const { file } = entry;
  const bytes = files.get(file);
  if (!bytes) return { problem: { kind: "missing-file", file } };
  if ((await sha256Hex(bytes)) !== entry.sha256) return { problem: { kind: "changed-hash", file } };
  if (bytes.byteLength !== entry.bytes) return { problem: { kind: "size-mismatch", file } };
  const parsed = parseJson(bytes);
  if (!parsed.ok || !isBatchFile(parsed.value, file)) return { problem: { kind: "malformed-batch", file } };
  if (parsed.value.bundleId !== manifest.bundleId) return { problem: { kind: "other-bundle", file } };
  const kinds = kindsOf(parsed.value.records);
  const sameKinds = kinds.length === entry.kinds.length && entry.kinds.every((kind) => kinds.includes(kind));
  if (entry.unitCount !== parsed.value.records.length || !sameKinds) return { problem: { kind: "batch-mismatch", file } };
  const mismatch = slotProblems(file, parsed.value.records);
  return { units: parsed.value.records.map(({ unit }) => unitKeyOf(unit)), mismatch };
}

// Check that every unit is in exactly one batch, in the manifest and in the batch files.
// `held` holds the units of each batch file that passed its checks. A file that failed is already a problem.
function unitProblems(manifest: Manifest, held: ReadonlyMap<string, UnitKey[]>): BundleProblem[] {
  const listed = manifest.units.map((unit) => ({ unit: unitKeyOf(unit), batch: unit.batch }));
  const inFiles = [...held].flatMap(([batch, units]) => units.map((unit) => ({ unit, batch })));

  const twice = unitsInTwoBatches(listed);
  const reported = new Set(twice.map((problem) => unitKeyText(problem.unit)));
  for (const problem of unitsInTwoBatches(inFiles)) {
    if (!reported.has(unitKeyText(problem.unit))) {
      twice.push(problem);
      reported.add(unitKeyText(problem.unit));
    }
  }

  const batchNames = new Set(manifest.batches.map(({ file }) => file));
  const heldIn = new Map(inFiles.map(({ unit, batch }) => [unitKeyText(unit), batch]));
  const listedIn = new Map(listed.map(({ unit, batch }) => [unitKeyText(unit), batch]));

  const withoutBatch: BundleProblem[] = listed
    .filter(({ unit, batch }) => {
      const key = unitKeyText(unit);
      if (reported.has(key)) return false;
      if (!batchNames.has(batch)) return true;
      return held.has(batch) && heldIn.get(key) !== batch;
    })
    .map(({ unit }) => ({ kind: "unit-without-batch", unit }));

  const unlisted: BundleProblem[] = inFiles
    .filter(({ unit, batch }) => {
      const key = unitKeyText(unit);
      return !reported.has(key) && listedIn.get(key) !== batch;
    })
    .map(({ unit, batch }) => ({ kind: "unlisted-unit", file: batch, unit }));

  // The parts of a unit, over the manifest and the batch files together, so that a part count that differs between them
  // is a problem too.
  const parts = partProblems([...listed, ...inFiles].map(({ unit }) => unit));
  return [...twice, ...withoutBatch, ...unlisted, ...parts];
}

// The options of the check. With `subset` (Task 12), the person loads manifest.json and only the batch files to run
// now, so a batch file that is not loaded is not a problem. A split lookup must still load whole: a batch of its group
// that is not loaded, while another batch of the group is, stays a missing file.
export type CheckOptions = { subset?: boolean };

// The batch files that a subset may leave out: each one that is not loaded and that shares no split-lookup group with a
// loaded batch file.
function absentAllowed(manifest: Manifest, files: BundleFiles): Set<string> {
  const absent = new Set(manifest.batches.map(({ file }) => file).filter((file) => !files.get(file)));
  const groups = new Map<string, Set<string>>();
  for (const unit of manifest.units) {
    if (unit.parts === undefined) continue;
    const key = JSON.stringify([unit.kind, typeof unit.sourceId, unit.sourceId]);
    groups.set(key, (groups.get(key) ?? new Set()).add(unit.batch));
  }
  for (const group of groups.values()) {
    const list = [...group];
    if (list.some((file) => !absent.has(file))) for (const file of list) absent.delete(file);
  }
  return absent;
}

// Check that a loaded bundle is whole: a known format, every listed file present with its hash,
// and every unit in exactly one batch. Files that the manifest does not list, such as summary.md, are ignored.
// With the subset option, each loaded file gets the same checks, and a file that is not loaded is left out.
// It never throws. It returns each problem by kind.
export async function checkBundle(files: BundleFiles, { subset = false }: CheckOptions = {}): Promise<BundleCheck> {
  const read = readManifest(files);
  if ("problem" in read) return { problems: [read.problem], manifest: undefined };
  const { manifest } = read;

  const problems: BundleProblem[] = [];
  const held = new Map<string, UnitKey[]>();
  const skip = subset ? absentAllowed(manifest, files) : new Set<string>();
  for (const entry of manifest.batches) {
    if (held.has(entry.file) || skip.has(entry.file)) continue;
    const batch = await readBatch(manifest, entry, files);
    if ("problem" in batch) problems.push(batch.problem);
    else {
      held.set(entry.file, batch.units);
      problems.push(...batch.mismatch);
    }
  }
  problems.push(...batchListProblems(manifest.batches), ...unitProblems(manifest, held));
  return { problems, manifest };
}
