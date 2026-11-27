import { sha256Hex } from "./hash";
import {
  BUNDLE_FORMAT,
  KIND_OF_UNIT,
  MANIFEST_FILE,
  unitKeyOf,
  unitKeyText,
  type BatchFile,
  type BundleCut,
  type BundleKind,
  type BundleProblem,
  type BundleRecord,
  type BundleSource,
  type Manifest,
  type ManifestBatch,
  type ManifestUnit,
  type Reference,
  type UnitInTwoBatches,
  type UnitKey,
  type Unmoved,
} from "./types";

export { MANIFEST_FILE };

// One batch before export writes it: its file name, the batches it depends on, and its records.
export type BatchInput = { file: string; dependsOn: string[]; records: BundleRecord[] };

export type BuildManifestInput = {
  bundleId: string;
  source: BundleSource;
  cut: BundleCut;
  batches: BatchInput[];
  references: Reference[];
  unmoved: Unmoved[];
};

// `files` holds the manifest first, then each batch file in order.
export type BuildManifestResult =
  | { ok: true; manifest: Manifest; files: Map<string, Uint8Array> }
  | { ok: false; problems: BundleProblem[] };

const encoder = new TextEncoder();

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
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

// Two batches with one file name, a batch with the manifest's file name, and a dependency on an unknown batch.
export function batchListProblems(batches: readonly { file: string; dependsOn: readonly string[] }[]): BundleProblem[] {
  const problems: BundleProblem[] = [];
  const files = new Set<string>([MANIFEST_FILE]);
  for (const { file } of batches) {
    if (files.has(file)) problems.push({ kind: "duplicate-file", file });
    files.add(file);
  }
  for (const { file, dependsOn } of batches) {
    for (const dependency of dependsOn) {
      if (!files.has(dependency) || dependency === MANIFEST_FILE) {
        problems.push({ kind: "unknown-dependency", file, dependsOn: dependency });
      }
    }
  }
  return problems;
}

function structureProblems(batches: readonly BatchInput[]): BundleProblem[] {
  const entries = batches.flatMap(({ file, records }) => records.map(({ unit }) => ({ unit, batch: file })));
  return [...batchListProblems(batches), ...unitsInTwoBatches(entries)];
}

function kindsOf(records: readonly BundleRecord[]): BundleKind[] {
  return [...new Set(records.map(({ unit }) => KIND_OF_UNIT[unit.kind]))];
}

// Build the manifest and the bytes of every file of the bundle.
// It refuses a unit in two batches, two batches with one file name, and a dependency on an unknown batch.
export async function buildManifest(input: BuildManifestInput): Promise<BuildManifestResult> {
  const problems = structureProblems(input.batches);
  if (problems.length > 0) return { ok: false, problems };

  const batchFiles = new Map<string, Uint8Array>();
  const batches: ManifestBatch[] = [];
  const units: ManifestUnit[] = [];
  for (const { file, dependsOn, records } of input.batches) {
    const batch: BatchFile = {
      format: BUNDLE_FORMAT,
      bundleId: input.bundleId,
      file,
      records: records.map(({ unit, sourceIds, body }) => ({ unit: unitKeyOf(unit), sourceIds, body })),
    };
    const bytes = encode(batch);
    batchFiles.set(file, bytes);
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
    source: input.source,
    cut: input.cut,
    units,
    batches,
    references: input.references,
    unmoved: input.unmoved,
  };
  return { ok: true, manifest, files: new Map([[MANIFEST_FILE, encode(manifest)], ...batchFiles]) };
}
