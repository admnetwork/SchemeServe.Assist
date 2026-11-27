import { sha256Hex } from "./hash";
import { MANIFEST_FILE, type BundleFiles, type Manifest } from "./types";
import { zipBundle } from "./zip";

// The file shapes of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 3 and 5.
// Spec, "The bundle": a zip, separate JSON files, and either of these with summary.md.
// - "zip": one .zip with every file of the bundle. summary.md goes in the zip.
// - "files": each file of the bundle as its own .json download, with the name that the manifest lists, so that the
//   files load back with no change. summary.md is its own download. Assist makes and gives one batch file at a time,
//   so that a very large cut does not need every batch in memory at once.
// checkBundle ignores a file that the manifest does not list, so summary.md never blocks an import.

export type BundleShape = "zip" | "files";

export const SUMMARY_FILE = "summary.md";

// The size rule for the recommended shape: the zip up to this total size of the bundle files, separate files above it.
// The browser builds a zip in memory. This is a working default until Nic measures the largest real scheme
// (spec, "Decisions for this slice", size limits, and Open question 1).
export const ZIP_MAX_BYTES = 50 * 1024 * 1024;

// The total size of every file of the bundle, in bytes.
export function bundleBytes(files: BundleFiles): number {
  let total = 0;
  for (const [, bytes] of files) total += bytes.byteLength;
  return total;
}

export function recommendShape(bytes: number): BundleShape {
  return bytes <= ZIP_MAX_BYTES ? "zip" : "files";
}

export type BundleDownload = { name: string; bytes: Uint8Array; type: string };

export type ShapeOptions = {
  shape: BundleShape;
  // The name of the zip for the zip shape.
  zipName: string;
  // The text of summary.md. No text means no summary.
  summary?: string;
};

// A batch file whose bytes no longer have the hash that the manifest lists, or that is missing. Assist gives no
// further file.
export class BundleChangedError extends Error {
  constructor(readonly file: string) {
    super("A batch file no longer has the hash that the manifest lists.");
    this.name = "BundleChangedError";
  }
}

// The bytes of one batch file, after a check that they have the hash that the manifest lists. So the hash of each batch
// is over the exact bytes that the person gets.
async function checkedBatch(files: BundleFiles, { file, sha256 }: Manifest["batches"][number]): Promise<Uint8Array> {
  const bytes = files.get(file);
  if (!bytes || (await sha256Hex(bytes)) !== sha256) throw new BundleChangedError(file);
  return bytes;
}

// The downloads of the bundle in the chosen shape: the manifest, each batch in the order of the manifest, then
// summary.md. A batch file that fails its hash stops the downloads with BundleChangedError.
// - "files": one download at a time. buildManifest gives files that make the bytes of a batch only when asked, so the
//   bytes of one batch at a time are in memory here. The browser keeps each given file until it revokes its URL
//   (download.ts).
// - "zip": fflate builds the zip in memory. It needs the bytes of every batch and the whole zip at once.
export async function* bundleDownloads(files: BundleFiles, manifest: Manifest, { shape, zipName, summary }: ShapeOptions): AsyncGenerator<BundleDownload> {
  const manifestBytes = files.get(MANIFEST_FILE);
  if (!manifestBytes) throw new BundleChangedError(MANIFEST_FILE);
  const summaryBytes = summary === undefined ? undefined : new TextEncoder().encode(summary);
  if (shape === "zip") {
    const all = new Map<string, Uint8Array>([[MANIFEST_FILE, manifestBytes]]);
    for (const batch of manifest.batches) all.set(batch.file, await checkedBatch(files, batch));
    if (summaryBytes) all.set(SUMMARY_FILE, summaryBytes);
    yield { name: zipName, bytes: zipBundle(all), type: "application/zip" };
    return;
  }
  yield { name: MANIFEST_FILE, bytes: manifestBytes, type: "application/json" };
  for (const batch of manifest.batches) yield { name: batch.file, bytes: await checkedBatch(files, batch), type: "application/json" };
  if (summaryBytes) yield { name: SUMMARY_FILE, bytes: summaryBytes, type: "text/markdown" };
}
