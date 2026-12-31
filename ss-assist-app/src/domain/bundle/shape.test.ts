import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkBundle } from "./check";
import { buildManifest } from "./manifest";
import { readBundleFiles, ZIP_READ_MAX_BYTES } from "./read";
import { BundleChangedError, bundleDownloads, bundleFile, recommendShape, SUMMARY_FILE, type BatchCount, type BundleDownload, type ShapeOptions } from "./shape";
import { MANIFEST_FILE, type BundleFiles, type Manifest } from "./types";
import { ZIP_SLICE_BYTES } from "./zip";

// The file shapes of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// Spec, "The bundle": a zip, separate JSON files, and either of these with summary.md. Synthetic data only.

const ZIP = "assist-bundle-live-scheme-501-saved.zip";
const SUMMARY = "# Synthetic summary\n";

async function built() {
  const result = await buildManifest({
    bundleId: "b-shape-1",
    source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set"], riskGroups: [], insurers: [] },
    batches: [
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [{ unit: { kind: "question-set", sourceId: 501 }, sourceIds: [], body: { pageTriggers: [] } }],
      },
      {
        file: "rules-1.json",
        dependsOn: [],
        records: [{ unit: { kind: "rule", sourceId: 4001 }, sourceIds: [], body: { description: "Synth rule" } }],
      },
    ],
    references: [],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return result;
}

async function files() {
  return (await built()).files;
}

async function collect(files: BundleFiles, manifest: Manifest, options: ShapeOptions): Promise<BundleDownload[]> {
  const downloads: BundleDownload[] = [];
  for await (const item of bundleDownloads(files, manifest, options)) downloads.push(item);
  return downloads;
}

async function bytesOf({ content }: BundleDownload): Promise<Uint8Array> {
  return content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content;
}

async function loadedOf(downloads: BundleDownload[]): Promise<Map<string, Uint8Array>> {
  return new Map(await Promise.all(downloads.map(async (item) => [item.name, await bytesOf(item)] as const)));
}

// A made-up bundle of several batches. Each batch is larger than one slice of the zip (zip.ts).
async function largeBundle(count: number) {
  const result = await buildManifest({
    bundleId: "b-shape-2",
    source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
    batches: Array.from({ length: count }, (_, batch) => ({
      file: `rules-${batch + 1}.json`,
      dependsOn: [],
      records: [
        {
          unit: { kind: "rule" as const, sourceId: 4001 + batch },
          sourceIds: [],
          body: { description: `Synth rule ${batch}`, notes: Array.from({ length: 60_000 }, (_, row) => `made-up £ row ${batch * 60_000 + row * 7919}`) },
        },
      ],
    })),
    references: [],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return result;
}

// The files of a bundle that record each name asked for.
function watched(files: BundleFiles, asked: string[]): BundleFiles {
  return {
    get: (name) => {
      asked.push(name);
      return files.get(name);
    },
    keys: () => files.keys(),
    [Symbol.iterator]: () => files[Symbol.iterator](),
  };
}

describe("recommendShape", () => {
  it("recommends the zip up to the size that the import can read, and separate files above it", () => {
    expect(recommendShape(0)).toBe("zip");
    expect(recommendShape(280 * 1024 * 1024)).toBe("zip");
    expect(recommendShape(ZIP_READ_MAX_BYTES)).toBe("zip");
    expect(recommendShape(ZIP_READ_MAX_BYTES + 1)).toBe("files");
  });
});

describe("bundleDownloads", () => {
  it("gives one zip for the zip shape, which passes the whole-bundle check when loaded back", async () => {
    const { files, manifest } = await built();
    const downloads = await collect(files, manifest, { shape: "zip", zipName: ZIP });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([{ name: ZIP, type: "application/zip" }]);
    const unzipped = unzipSync(await bytesOf(downloads[0]));
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json", "rules-1.json"]);
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });

  it("gives a zip of several large batches that the import loads, with the same bytes and no problem", async () => {
    const { files, manifest } = await largeBundle(4);
    const [zip] = await collect(files, manifest, { shape: "zip", zipName: ZIP, summary: SUMMARY });
    expect(Math.min(...manifest.batches.map(({ bytes }) => bytes))).toBeGreaterThan(ZIP_SLICE_BYTES);
    const read = await readBundleFiles([new File([zip.content as Blob], ZIP)]);
    if (!read.ok) throw new Error(read.refusal);
    expect([...read.files.keys()]).toEqual([MANIFEST_FILE, "rules-1.json", "rules-2.json", "rules-3.json", "rules-4.json"]);
    for (const [name, bytes] of files) expect(Buffer.compare(read.files.get(name)!, bytes)).toBe(0);
    expect((await checkBundle(read.files)).problems).toEqual([]);
  });

  it.each(["files", "zip"] as const)("tells the count before it makes each batch, one batch at a time, for the %s shape", async (shape) => {
    const { files, manifest } = await built();
    const seen: (string | BatchCount)[] = [];
    const asked = { push: (name: string) => seen.push(name) } as unknown as string[];
    await collect(watched(files, asked), manifest, { shape, zipName: ZIP, onBatch: (count) => void seen.push(count) });
    expect(seen).toEqual([MANIFEST_FILE, { batch: 1, total: 2 }, "question-set-1.json", { batch: 2, total: 2 }, "rules-1.json"]);
  });

  it.each(["files", "zip"] as const)("makes no further batch and gives no zip when the caller no longer wants it, for the %s shape", async (shape) => {
    const { files, manifest } = await built();
    const asked: string[] = [];
    let isWanted = true;
    const downloads = await collect(watched(files, asked), manifest, { shape, zipName: ZIP, onBatch: () => void (isWanted = false), isCurrent: () => isWanted });
    expect(asked).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    expect(downloads.map(({ name }) => name)).not.toContain(ZIP);
  });

  it("puts summary.md in the zip, and the zip still passes the whole-bundle check", async () => {
    const { files, manifest } = await built();
    const downloads = await collect(files, manifest, { shape: "zip", zipName: ZIP, summary: SUMMARY });
    const unzipped = unzipSync(await bytesOf(downloads[0]));
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json", "rules-1.json", SUMMARY_FILE]);
    expect(new TextDecoder().decode(unzipped[SUMMARY_FILE])).toBe(SUMMARY);
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });

  it("gives each file of the bundle as its own JSON download, byte for byte, for the separate-files shape", async () => {
    const { files, manifest } = await built();
    const downloads = await collect(files, manifest, { shape: "files", zipName: ZIP });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: MANIFEST_FILE, type: "application/json" },
      { name: "question-set-1.json", type: "application/json" },
      { name: "rules-1.json", type: "application/json" },
    ]);
    for (const item of downloads) expect(await bytesOf(item)).toEqual(files.get(item.name));
    const loaded = await loadedOf(downloads);
    expect((await checkBundle(loaded)).problems).toEqual([]);
  });

  it("adds summary.md as its own download to the separate files, and the files still pass the whole-bundle check", async () => {
    const { files, manifest } = await built();
    const downloads = await collect(files, manifest, { shape: "files", zipName: ZIP, summary: SUMMARY });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: MANIFEST_FILE, type: "application/json" },
      { name: "question-set-1.json", type: "application/json" },
      { name: "rules-1.json", type: "application/json" },
      { name: SUMMARY_FILE, type: "text/markdown" },
    ]);
    const loaded = await loadedOf(downloads);
    expect((await checkBundle(loaded)).problems).toEqual([]);
  });

  it("makes the bytes of each batch file only when the caller takes that file, for the separate-files shape", async () => {
    const { files, manifest } = await built();
    const asked: string[] = [];
    const downloads = bundleDownloads(watched(files, asked), manifest, { shape: "files", zipName: ZIP });
    expect((await downloads.next()).value?.name).toBe(MANIFEST_FILE);
    expect(asked).toEqual([MANIFEST_FILE]);
    expect((await downloads.next()).value?.name).toBe("question-set-1.json");
    expect(asked).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    expect((await downloads.next()).value?.name).toBe("rules-1.json");
    expect(asked).toEqual([MANIFEST_FILE, "question-set-1.json", "rules-1.json"]);
  });

  it.each(["files", "zip"] as const)("stops with BundleChangedError when a batch file no longer has its hash, for the %s shape", async (shape) => {
    const { files, manifest } = await built();
    const changed: BundleFiles = {
      get: (name) => (name === "rules-1.json" ? new TextEncoder().encode("{}") : files.get(name)),
      keys: () => files.keys(),
      [Symbol.iterator]: () => files[Symbol.iterator](),
    };
    const given: string[] = [];
    await expect(
      (async () => {
        for await (const item of bundleDownloads(changed, manifest, { shape, zipName: ZIP })) given.push(item.name);
      })(),
    ).rejects.toBeInstanceOf(BundleChangedError);
    expect(given).not.toContain("rules-1.json");
    expect(given).not.toContain(ZIP);
  });
});

// Slice 19 Task 26: the viewer takes one file, with the check of a download.
describe("bundleFile", () => {
  it("gives the manifest and a batch, and nothing for another name", async () => {
    const { files, manifest } = await largeBundle(1);
    expect(await bundleFile(files, manifest, MANIFEST_FILE)).toBe(files.get(MANIFEST_FILE));
    expect(await bundleFile(files, manifest, "rules-1.json")).toEqual(files.get("rules-1.json"));
    expect(await bundleFile(files, manifest, "other.json")).toBeUndefined();
  });

  it("refuses a batch that changed after the build", async () => {
    const { files, manifest } = await largeBundle(1);
    const changed = new Map([...files, ["rules-1.json", new TextEncoder().encode("{}")]]);
    await expect(bundleFile(changed, manifest, "rules-1.json")).rejects.toThrow(BundleChangedError);
  });
});
