import { Zip, ZipDeflate } from "fflate";

// A zip of files that code makes piece by piece (slice 19 Task 28). Only one piece and the compressed parts are in memory.
export type PieceFile = { name: string; pieces: Iterable<Uint8Array> };

// A new task, so that the page can draw and answer a click. A message has no minimum wait. A timer has one.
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

// `files` gives the next file only after the last piece of the one before, so a list of the files can come last.
export async function zipPieces(files: Iterable<PieceFile>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, part) => {
    if (error) failure = error;
    else parts.push(part);
  });
  for (const { name, pieces } of files) {
    const file = new ZipDeflate(name, { level: 6 });
    zip.add(file);
    for (const piece of pieces) {
      file.push(piece);
      if (failure) throw failure;
      await nextTask();
    }
    file.push(new Uint8Array(0), true);
  }
  zip.end();
  if (failure) throw failure;
  const all = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all;
}
