import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { changedJson, syntheticBundle } from "../../../test/bundle";
import { checkBundle } from "./check";
import { manifestFormat, readBundleFiles, splitLookups, ZIP_READ_MAX_BYTES, type LoadedFile } from "./read";
import { MANIFEST_FILE } from "./types";
import { zipBundle } from "./zip";

// Slice 7 Task 6: load a bundle from a zip or from its JSON files, and find each split lookup. Synthetic data only.

function file(name: string, bytes: Uint8Array): LoadedFile {
  return { name, arrayBuffer: async () => bytes.slice().buffer };
}

function filesOf(bundle: Map<string, Uint8Array>): LoadedFile[] {
  return [...bundle].map(([name, bytes]) => file(name, bytes));
}

describe("readBundleFiles", () => {
  it("reads a zip to the files of the bundle, and checkBundle finds no problem", async () => {
    const bundle = await syntheticBundle();
    const read = await readBundleFiles([file("assist-bundle.zip", zipBundle(bundle))]);
    if (!read.ok) throw new Error(`refused: ${read.refusal}`);
    expect([...read.files.keys()].sort()).toEqual([...bundle.keys()].sort());
    expect((await checkBundle(read.files)).problems).toEqual([]);
  });

  it("reads the JSON files of a bundle and leaves out summary.md", async () => {
    const bundle = await syntheticBundle();
    const read = await readBundleFiles([...filesOf(bundle), file("summary.md", new TextEncoder().encode("# Bundle"))]);
    if (!read.ok) throw new Error(`refused: ${read.refusal}`);
    expect([...read.files.keys()].sort()).toEqual([...bundle.keys()].sort());
    expect((await checkBundle(read.files)).problems).toEqual([]);
  });

  it("reads the files of a zip with one folder, and leaves out summary.md and other entries", async () => {
    const bundle = await syntheticBundle();
    const entries: Record<string, Uint8Array> = { "export/summary.md": new Uint8Array([35]), "__MACOSX/export/._manifest.json": new Uint8Array([0]) };
    for (const [name, bytes] of bundle) entries[`export/${name}`] = bytes;
    const read = await readBundleFiles([file("bundle.zip", zipSync(entries))]);
    if (!read.ok) throw new Error(`refused: ${read.refusal}`);
    expect([...read.files.keys()].sort()).toEqual([...bundle.keys()].sort());
  });

  // Slice 19 Task 8, P18: the person dropped the zip of the rating files into the import.
  it("names the files of the ratings, in a zip or loose, but not when a manifest is with them", async () => {
    const list = file("rating-files.csv", new Uint8Array([1]));
    const zip = (entries: Record<string, Uint8Array>) => readBundleFiles([file("rating-files-dev-scheme-5.zip", zipSync(entries))]);
    const refused = { ok: false, refusal: "rating-files" };
    expect(await zip({ "rating-files.csv": new Uint8Array([1]), "Synth NewBusiness.csv": new Uint8Array([2]) })).toEqual(refused);
    expect(await zip({ "ratings/rating-files.csv": new Uint8Array([1]) })).toEqual(refused);
    expect(await readBundleFiles([list, file("Synth NewBusiness.csv", new Uint8Array([2]))])).toEqual(refused);
    expect((await zip({ "rating-files.csv": new Uint8Array([1]), "manifest.json": new Uint8Array([123, 125]) })).ok).toBe(true);
  });

  // The review of Task 8, N1: the set holds a bundle, so it is not true that the files are only rating files.
  it("tells the list of the rating files beside a bundle from rating files alone", async () => {
    const bundle = await syntheticBundle();
    const list = file("rating-files.csv", new Uint8Array([1]));
    const refused = { ok: false, refusal: "rating-files-with-others" };
    expect(await readBundleFiles([list, file("bundle.zip", zipBundle(bundle))])).toEqual(refused);
    expect(await readBundleFiles([file(MANIFEST_FILE, bundle.get(MANIFEST_FILE) ?? new Uint8Array()), list])).toEqual(refused);
  });

  it("refuses no file, a file of another kind, two files with one name, a zip with other files, and a broken zip", async () => {
    const bundle = await syntheticBundle();
    const manifest = bundle.get(MANIFEST_FILE) ?? new Uint8Array();
    const zip = zipBundle(bundle);
    expect(await readBundleFiles([])).toEqual({ ok: false, refusal: "none" });
    expect(await readBundleFiles([file("bundle.pdf", manifest)])).toEqual({ ok: false, refusal: "kind" });
    expect(await readBundleFiles([file(MANIFEST_FILE, manifest), file(MANIFEST_FILE, manifest)])).toEqual({ ok: false, refusal: "same-name" });
    expect(await readBundleFiles([file("a.zip", zip), file(MANIFEST_FILE, manifest)])).toEqual({ ok: false, refusal: "zip-with-others" });
    expect(await readBundleFiles([file("a.zip", zip), file("b.zip", zip)])).toEqual({ ok: false, refusal: "zip-with-others" });
    expect(await readBundleFiles([file("a.zip", new Uint8Array([1, 2, 3, 4]))])).toEqual({ ok: false, refusal: "bad-zip" });
  });

  it("refuses a zip whose files are larger than the limit when unzipped, and reads it below the limit", async () => {
    const zip = zipSync({ "manifest.json": new Uint8Array(600), "rules-1.json": new Uint8Array(600) });
    expect(await readBundleFiles([file("bundle.zip", zip)], { maxZipBytes: 1000 })).toEqual({ ok: false, refusal: "too-large" });
    expect((await readBundleFiles([file("bundle.zip", zip)], { maxZipBytes: 1200 })).ok).toBe(true);
    expect(ZIP_READ_MAX_BYTES).toBe(512 * 1024 * 1024);
  });

  it("refuses a zip whose folders hold two files with one name", async () => {
    const bundle = await syntheticBundle();
    const manifest = bundle.get(MANIFEST_FILE) ?? new Uint8Array();
    const read = await readBundleFiles([file("bundle.zip", zipSync({ "a/manifest.json": manifest, "b/manifest.json": manifest }))]);
    expect(read).toEqual({ ok: false, refusal: "same-name" });
  });
});

describe("splitLookups", () => {
  it("lists each split lookup with its name, its part count, and the batches of its group", async () => {
    const bundle = await syntheticBundle();
    const check = await checkBundle(bundle);
    if (!check.manifest) throw new Error("expected a manifest");
    expect(splitLookups(check.manifest)).toEqual([{ sourceId: 3, name: "Synth Postcodes", parts: 2, batches: ["lookups-1.json", "lookups-2.json"] }]);
  });
});

describe("manifestFormat", () => {
  it("gives the format name and version that the manifest states, also for a version that checkBundle refuses", async () => {
    const bundle = await syntheticBundle();
    bundle.set(MANIFEST_FILE, changedJson(bundle.get(MANIFEST_FILE), (value) => (value.format = { name: "schemeserve-assist-bundle", version: 7 })));
    expect((await checkBundle(bundle)).problems).toEqual([{ kind: "unknown-format" }]);
    expect(manifestFormat(bundle)).toEqual({ name: "schemeserve-assist-bundle", version: 7 });
    expect(manifestFormat(new Map())).toBeUndefined();
  });
});
