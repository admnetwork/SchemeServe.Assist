import { sha256Hex } from "./hash";
import { slotProblems } from "./slots";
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
  type BundleInsurer,
  type BundleRecord,
  type BundleScheme,
  type BundleSource,
  type CutItem,
  type Manifest,
  type ManifestBatch,
  type ManifestUnit,
  type NamedSourceId,
  type Reference,
  type SourceIdSlot,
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
  scheme: BundleScheme;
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
  return [...batchListProblems(batches), ...unitsInTwoBatches(entries), ...slots];
}

// Copy each field by name, so that an extra field of the input, such as a user name, never reaches a file.
function copyNamed({ sourceId, name }: NamedSourceId): NamedSourceId {
  return { sourceId, name };
}

function copySource({ environment, schemeId, schemeName, questionSetVersion, readAt }: BundleSource): BundleSource {
  return { environment, schemeId, schemeName, questionSetVersion, readAt };
}

function copyInsurer(insurer: BundleInsurer): BundleInsurer {
  const { sourceId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration } = insurer;
  return { sourceId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

function copyScheme({ primaryCategory, insurers }: BundleScheme): BundleScheme {
  return { primaryCategory: copyNamed(primaryCategory), insurers: insurers.map(copyInsurer) };
}

function copyCut({ kinds, riskGroups, insurers }: BundleCut): BundleCut {
  const items = (list: readonly CutItem[]) => list.map(copyNamed);
  return { kinds: [...kinds], riskGroups: items(riskGroups), insurers: items(insurers) };
}

function copyReference({ kind, sourceId, byName, name, held, reason }: Reference): Reference {
  return { kind, sourceId, ...(byName === true ? { byName } : {}), name, held, ...(reason === undefined ? {} : { reason }) };
}

function copyUnmoved({ kind, sourceId, item, name, reason }: Unmoved): Unmoved {
  return {
    kind,
    sourceId,
    ...(item === undefined ? {} : { item }),
    ...(name === undefined ? {} : { name }),
    reason,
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

function kindsOf(records: readonly BundleRecord[]): BundleKind[] {
  return [...new Set(records.map(({ unit }) => KIND_OF_UNIT[unit.kind]))];
}

// Build the manifest and the bytes of every file of the bundle.
// It refuses a unit in two batches, each problem that batchListProblems finds, and each text id slot whose text at
// the offset differs from its match. checkBundle runs the same slot check on import.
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
      records: records.map(({ unit, sourceIds, body }) => ({ unit: unitKeyOf(unit), sourceIds: sourceIds.map(copySlot), body })),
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
    source: copySource(input.source),
    scheme: copyScheme(input.scheme),
    cut: copyCut(input.cut),
    units,
    batches,
    references: input.references.map(copyReference),
    unmoved: input.unmoved.map(copyUnmoved),
  };
  return { ok: true, manifest, files: new Map([[MANIFEST_FILE, encode(manifest)], ...batchFiles]) };
}
