import { sha256Hex } from "./hash";
import { ZIP_READ_MAX_BYTES } from "./read";
import { MANIFEST_FILE, type BundleFiles, type Manifest } from "./types";
import { zipStream, type ZipEntry } from "./zip";

// The file shapes of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 3 and 5.
// Spec, "The bundle": a zip, separate JSON files, and either of these with summary.md.
// - "zip": one .zip with every file of the bundle. summary.md goes in the zip.
// - "files": each file of the bundle as its own .json download, with the name that the manifest lists, so that the
//   files load back with no change. summary.md is its own download.
// For each shape, Assist makes one batch file at a time, so that a large cut does not need every batch in memory at once.
// checkBundle ignores a file that the manifest does not list, so summary.md never blocks an import.

export type BundleShape = "zip" | "files";

export const SUMMARY_FILE = "summary.md";

// The recommended shape: the zip up to the size that the import can read from one zip, and separate files above it. The limit
// is the one of the import, so that Assist does not recommend a zip that it cannot load (Nic, 2026-12-31).
export function recommendShape(bytes: number): BundleShape {
  return bytes <= ZIP_READ_MAX_BYTES ? "zip" : "files";
}

// The zip is a Blob of its parts. Each other file is its bytes.
export type BundleDownload = { name: string; content: Uint8Array | Blob; type: string };

// The number of the batch in progress, from 1, and the count of batches.
export type BatchCount = { batch: number; total: number };

export type ShapeOptions = {
  shape: BundleShape;
  // The name of the zip for the zip shape.
  zipName: string;
  // The text of summary.md. No text means no summary.
  summary?: string;
  // Told before Assist makes each batch file.
  onBatch?: (count: BatchCount) => void;
  // False when the person no longer wants the files. Assist then makes and gives no further file.
  isCurrent?: () => boolean;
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

// One file of the bundle by its name, for the viewer: the manifest, or a batch with the same check as in a download.
export async function bundleFile(files: BundleFiles, manifest: Manifest, name: string): Promise<Uint8Array | undefined> {
  if (name === MANIFEST_FILE) return files.get(name);
  const batch = manifest.batches.find(({ file }) => file === name);
  return batch && checkedBatch(files, batch);
}

// The downloads of the bundle in the chosen shape: the manifest, each batch in the order of the manifest, then
// summary.md. A batch file that fails its hash stops the downloads with BundleChangedError.
// buildManifest gives files that make the bytes of a batch only when asked, so the bytes of one batch at a time are in
// memory here.
// - "files": one download at a time. The browser keeps each given file until it revokes its URL (download.ts).
// - "zip": one download, after the last batch. The compressed parts stay in memory until then (zipStream in zip.ts).
export async function* bundleDownloads(files: BundleFiles, manifest: Manifest, { shape, zipName, summary, onBatch, isCurrent = () => true }: ShapeOptions): AsyncGenerator<BundleDownload> {
  const manifestBytes = files.get(MANIFEST_FILE);
  if (!manifestBytes) throw new BundleChangedError(MANIFEST_FILE);
  const summaryBytes = summary === undefined ? undefined : new TextEncoder().encode(summary);
  async function* batches(): AsyncGenerator<{ name: string; bytes: Uint8Array }> {
    const total = manifest.batches.length;
    for (const [index, batch] of manifest.batches.entries()) {
      if (!isCurrent()) return;
      onBatch?.({ batch: index + 1, total });
      yield { name: batch.file, bytes: await checkedBatch(files, batch) };
    }
  }
  if (shape === "zip") {
    async function* entries(): AsyncGenerator<ZipEntry> {
      yield { name: MANIFEST_FILE, bytes: manifestBytes! };
      yield* batches();
      if (summaryBytes) yield { name: SUMMARY_FILE, bytes: summaryBytes };
    }
    const content = await zipStream(entries());
    if (isCurrent()) yield { name: zipName, content, type: "application/zip" };
    return;
  }
  yield { name: MANIFEST_FILE, content: manifestBytes, type: "application/json" };
  for await (const { name, bytes } of batches()) yield { name, content: bytes, type: "application/json" };
  if (summaryBytes && isCurrent()) yield { name: SUMMARY_FILE, content: summaryBytes, type: "text/markdown" };
}
