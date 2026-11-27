import type { BundleFiles } from "./types";
import { zipBundle } from "./zip";

// The file shapes of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// Spec, "The bundle": a zip, separate JSON files, and either of these with summary.md.
// - "zip": one .zip with every file of the bundle. summary.md goes in the zip.
// - "files": each file of the bundle as its own .json download, with the name that the manifest lists, so that the
//   files load back with no change. summary.md is its own download.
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
  for (const bytes of files.values()) total += bytes.byteLength;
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

// The downloads of the bundle in the chosen shape, in the order of `files`, then summary.md.
export function shapeDownloads(files: BundleFiles, { shape, zipName, summary }: ShapeOptions): BundleDownload[] {
  const summaryBytes = summary === undefined ? undefined : new TextEncoder().encode(summary);
  if (shape === "zip") {
    const all = new Map(files);
    if (summaryBytes) all.set(SUMMARY_FILE, summaryBytes);
    return [{ name: zipName, bytes: zipBundle(all), type: "application/zip" }];
  }
  const downloads: BundleDownload[] = [...files].map(([name, bytes]) => ({ name, bytes, type: "application/json" }));
  if (summaryBytes) downloads.push({ name: SUMMARY_FILE, bytes: summaryBytes, type: "text/markdown" });
  return downloads;
}
