import { zipSync, type Zippable } from "fflate";
import type { BundleFiles } from "./types";

// The zip shape of a bundle: one .zip with every file of the bundle, in the order of `files`.
// buildManifest gives the manifest first. The bytes of each file go in the zip without change, so each batch keeps the
// hash that the manifest lists. fflate builds the zip in memory with no native code.
export function zipBundle(files: BundleFiles): Uint8Array {
  const entries: Zippable = {};
  for (const [name, bytes] of files) entries[name] = bytes;
  return zipSync(entries);
}
