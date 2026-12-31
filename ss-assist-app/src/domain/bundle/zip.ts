import { Zip, ZipDeflate, zipSync, type Zippable } from "fflate";
import type { BundleFiles } from "./types";

// The zip shape of a bundle: one .zip with every file of the bundle, in the order of `files`.
// buildManifest gives the manifest first. The bytes of each file go in the zip without change, so each batch keeps the
// hash that the manifest lists. fflate builds the zip with no native code.

// A small zip in one step. It needs the bytes of every file and the whole zip at the same time.
export function zipBundle(files: BundleFiles): Uint8Array {
  const entries: Zippable = {};
  for (const [name, bytes] of files) entries[name] = bytes;
  return zipSync(entries);
}

// The part of a file that zipStream compresses in one step. The page gets time after each part.
export const ZIP_SLICE_BYTES = 1024 * 1024;

// pieces: a file that code makes piece by piece, such as the CSV file of a lookup (jobs/import/lookup-files.ts).
export type ZipEntry = { name: string } & ({ bytes: Uint8Array } | { pieces: Iterable<Uint8Array> });

// A new task, so that the page can draw and answer a click. A message has no minimum wait. A timer has one, and the browser
// makes it longer for a tab in the background.
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

// A zip of a bundle of any size. It takes one file at a time, compresses it, and drops it before it asks for the next one. So
// only the bytes of one file, or of one piece of it, and the compressed parts are in memory. fflate can also compress in a Web Worker, but it starts
// the Worker from a blob: URL, and the Content-Security-Policy of the app refuses that (src/worker/headers.ts).
export async function zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, part) => {
    if (error) failure = error;
    else parts.push(part as Uint8Array<ArrayBuffer>);
  });
  for await (const entry of entries) {
    const file = new ZipDeflate(entry.name, { level: 6 });
    zip.add(file);
    for (const piece of "pieces" in entry ? entry.pieces : [entry.bytes]) {
      for (let at = 0; at < piece.byteLength; at += ZIP_SLICE_BYTES) {
        file.push(piece.subarray(at, at + ZIP_SLICE_BYTES));
        if (failure) throw failure;
        await nextTask();
      }
    }
    file.push(new Uint8Array(0), true);
    if (failure) throw failure;
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(parts, { type: "application/zip" });
}
