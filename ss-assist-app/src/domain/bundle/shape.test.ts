import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkBundle } from "./check";
import { buildManifest } from "./manifest";
import { bundleBytes, recommendShape, shapeDownloads, SUMMARY_FILE, ZIP_MAX_BYTES } from "./shape";
import { MANIFEST_FILE } from "./types";

// The file shapes of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// Spec, "The bundle": a zip, separate JSON files, and either of these with summary.md. Synthetic data only.

const ZIP = "assist-bundle-live-scheme-501-saved.zip";
const SUMMARY = "# Synthetic summary\n";

async function files() {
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
    ],
    references: [],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return result.files;
}

describe("recommendShape", () => {
  it("recommends the zip up to the zip limit, and separate files above it", () => {
    expect(recommendShape(0)).toBe("zip");
    expect(recommendShape(ZIP_MAX_BYTES)).toBe("zip");
    expect(recommendShape(ZIP_MAX_BYTES + 1)).toBe("files");
  });
});

describe("bundleBytes", () => {
  it("gives the total size of every file of the bundle", async () => {
    const bundle = await files();
    const total = [...bundle.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0);
    expect(bundleBytes(bundle)).toBe(total);
  });
});

describe("shapeDownloads", () => {
  it("gives one zip for the zip shape, which passes the whole-bundle check when loaded back", async () => {
    const downloads = shapeDownloads(await files(), { shape: "zip", zipName: ZIP });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([{ name: ZIP, type: "application/zip" }]);
    const unzipped = unzipSync(downloads[0].bytes);
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });

  it("puts summary.md in the zip, and the zip still passes the whole-bundle check", async () => {
    const downloads = shapeDownloads(await files(), { shape: "zip", zipName: ZIP, summary: SUMMARY });
    const unzipped = unzipSync(downloads[0].bytes);
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json", SUMMARY_FILE]);
    expect(new TextDecoder().decode(unzipped[SUMMARY_FILE])).toBe(SUMMARY);
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });

  it("gives each file of the bundle as its own JSON download, byte for byte, for the separate-files shape", async () => {
    const bundle = await files();
    const downloads = shapeDownloads(bundle, { shape: "files", zipName: ZIP });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: MANIFEST_FILE, type: "application/json" },
      { name: "question-set-1.json", type: "application/json" },
    ]);
    for (const { name, bytes } of downloads) expect(bytes).toEqual(bundle.get(name));
    const loaded = new Map(downloads.map(({ name, bytes }) => [name, bytes]));
    expect((await checkBundle(loaded)).problems).toEqual([]);
  });

  it("adds summary.md as its own download to the separate files, and the files still pass the whole-bundle check", async () => {
    const downloads = shapeDownloads(await files(), { shape: "files", zipName: ZIP, summary: SUMMARY });
    expect(downloads.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: MANIFEST_FILE, type: "application/json" },
      { name: "question-set-1.json", type: "application/json" },
      { name: SUMMARY_FILE, type: "text/markdown" },
    ]);
    const loaded = new Map(downloads.map(({ name, bytes }) => [name, bytes]));
    expect((await checkBundle(loaded)).problems).toEqual([]);
  });
});
