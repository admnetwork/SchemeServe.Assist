import { checkBundle, type BundleCheck } from "./check";
import { dropLostLinks } from "./cut";
import { bundleRecords } from "./mapping";
import { manifestFormat, readBundleFiles, type LoadedFile, type LoadRefusal } from "./read";
import { KIND_OF_UNIT, type BundleFrom, type BundleRecord, type Manifest, type Unmoved } from "./types";

// The read of a bundle for the compare (slice 11 Task 17). It uses the reader and the check of the import. It makes no
// request, and it stores nothing.
// The compare copies nothing, so it takes a bundle that the reference scheme of a build refuses: a bundle that Assist
// built, and an export with a risk group cut. The view tells the person about both.

// The fields that problemView of the import panel reads.
export type CheckedFiles = { files: Map<string, Uint8Array>; check: BundleCheck; format: { name: unknown; version: unknown } | undefined };

export type CheckedRead =
  | { ok: true; manifest: Manifest; files: Map<string, Uint8Array> }
  | { ok: false; kind: "files"; refusal: LoadRefusal }
  | { ok: false; kind: "bundle"; checked: CheckedFiles };

// A bundle that passes checkBundle, or why not.
export async function readCheckedBundle(list: readonly LoadedFile[]): Promise<CheckedRead> {
  const read = await readBundleFiles(list);
  if (!read.ok) return { ok: false, kind: "files", refusal: read.refusal };
  const check = await checkBundle(read.files);
  const { manifest } = check;
  if (manifest === undefined || check.problems.length > 0) return { ok: false, kind: "bundle", checked: { files: read.files, check, format: manifestFormat(read.files) } };
  return { ok: true, manifest, files: read.files };
}

export type ComparedBundle = BundleFrom & {
  bundleId: string;
  records: BundleRecord[];
  // The names of the risk groups of a cut. The other risk groups are then not in the bundle.
  riskGroupCut: string[];
  // Each page, trigger, and validator that the export could not put in the bundle. The compare cannot count them.
  unmoved: Unmoved[];
};

export type ComparedRead = { ok: true; bundle: ComparedBundle } | Exclude<CheckedRead, { ok: true }> | { ok: false; kind: "no-question-set" };

export async function readComparedBundle(list: readonly LoadedFile[]): Promise<ComparedRead> {
  const read = await readCheckedBundle(list);
  if (!read.ok) return read;
  const { manifest, files } = read;
  const records = bundleRecords(files, manifest).filter(({ unit }) => KIND_OF_UNIT[unit.kind] === "question-set");
  if (!records.some(({ unit }) => unit.kind === "question-set")) return { ok: false, kind: "no-question-set" };
  const from: BundleFrom = manifest.origin ? { origin: manifest.origin } : { source: manifest.source };
  return {
    ok: true,
    bundle: {
      ...from,
      bundleId: manifest.bundleId,
      records,
      riskGroupCut: manifest.cut.riskGroups.map(({ name, sourceId }) => name || String(sourceId)),
      unmoved: questionSetUnmoved(manifest),
    },
  };
}

export function questionSetUnmoved({ unmoved }: Manifest): Unmoved[] {
  return unmoved.filter(({ kind }) => KIND_OF_UNIT[kind] === "question-set");
}

const LOST_TARGET = "Its target is not in the question set, so the compare does not count it. SchemeServe removes such an item when it reads the set.";

// Each trigger and validator of the records whose target does not exist. An export leaves these items out, so an export
// gives none. A set that Assist built can still hold them. So the two sides have the same count only without them.
export function lostLinksOf(records: readonly BundleRecord[]): Unmoved[] {
  const settings = records.find(({ unit }) => unit.kind === "question-set")?.body as Record<string, unknown> | undefined;
  const questionPages = records.filter(({ unit }) => unit.kind === "page").map(({ body }) => body);
  return dropLostLinks({ ...settings, questionPages }).lost.map((item) => ({ ...item, reason: LOST_TARGET }));
}
