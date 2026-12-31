import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkBundle } from "./check";
import { buildManifest } from "./manifest";
import { MANIFEST_FILE } from "./types";
import { zipBundle, zipStream, ZIP_SLICE_BYTES, type ZipEntry } from "./zip";

// The zip shape of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 2. Synthetic data only.

async function files() {
  const result = await buildManifest({
    bundleId: "b-zip-1",
    source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set"], riskGroups: [], insurers: [] },
    batches: [
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [{ unit: { kind: "question-set", sourceId: 501 }, sourceIds: [], body: { pageTriggers: [] } }],
      },
    ],
    references: [],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return result.files;
}

describe("zipBundle", () => {
  it("gives one zip with the manifest first and each batch file, byte for byte", async () => {
    const bundle = await files();
    const unzipped = unzipSync(zipBundle(bundle));
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    for (const [name, bytes] of bundle) expect(unzipped[name]).toEqual(bytes);
  });

  it("gives files that pass the whole-bundle check when loaded back", async () => {
    const unzipped = unzipSync(zipBundle(await files()));
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });
});

describe("zipStream", () => {
  const unzip = async (zip: Blob) => unzipSync(new Uint8Array(await zip.arrayBuffer()));

  it("holds each file byte for byte, also an empty file and a file of one whole slice", async () => {
    const sizes = [0, 5, ZIP_SLICE_BYTES, ZIP_SLICE_BYTES + 1];
    const made = sizes.map((size, index) => ({ name: `synth-${index}.json`, bytes: Uint8Array.from({ length: size }, (_, at) => (at * 31) % 251) }));
    async function* entries() {
      yield* made;
    }
    const unzipped = await unzip(await zipStream(entries()));
    expect(Object.keys(unzipped)).toEqual(made.map(({ name }) => name));
    for (const { name, bytes } of made) expect(Buffer.compare(unzipped[name]!, bytes)).toBe(0);
  });

  // Slice 19 Task 28: the lookup files.
  it("takes a file in pieces, from a list with no wait", async () => {
    const encoder = new TextEncoder();
    const unzipped = await unzip(await zipStream([{ name: "synth.csv", pieces: ["a,b\r\n", "", "1,2\r\n"].map((text) => encoder.encode(text)) }, { name: "none.csv", pieces: [] }]));
    expect(new TextDecoder().decode(unzipped["synth.csv"])).toBe("a,b\r\n1,2\r\n");
    expect(unzipped["none.csv"]).toHaveLength(0);
  });

  it("asks for the next file only after it compressed the last one, and gives the page a turn after each slice", async () => {
    let turns = 0;
    let isDone = false;
    const turn = () => {
      turns += 1;
      if (!isDone) setImmediate(turn);
    };
    const seen: number[] = [];
    async function* entries(): AsyncGenerator<ZipEntry> {
      for (const name of ["synth-1.json", "synth-2.json"]) {
        seen.push(turns);
        yield { name, bytes: new Uint8Array(4 * ZIP_SLICE_BYTES) };
      }
      seen.push(turns);
    }
    setImmediate(turn);
    await zipStream(entries());
    isDone = true;
    expect(seen[1]! - seen[0]!).toBeGreaterThanOrEqual(3);
    expect(seen[2]! - seen[1]!).toBeGreaterThanOrEqual(3);
  });
});
