import { describe, expect, it } from "vitest";
import { MANIFEST } from "../../../test/import-plan";
import { addDoneBatch, addEntry, emptyImportMap } from "./import-map";
import { createdScheme, earlierBatchProblems, laterScheme, loadedBatches } from "./later-batch";
import { mappingKey } from "./mapping";

// Slice 7 Task 12, Nic's decisions of 2026-12-01: the person starts a later batch with manifest.json and only the batch
// files to run now. Assist refuses a loaded batch that depends on a batch that is neither loaded nor recorded done in
// the import map, and names each missing batch file. In the fixture, every batch depends on lookups-1.json.
// Every value here is synthetic.

const done = (file: string, sha256 = "0") => ({ file, sha256 });

describe("the batches of a later load", () => {
  it("lists the batch files of the manifest that are loaded, in the order of the manifest", () => {
    const files = new Map([
      ["rules-2.json", new Uint8Array()],
      ["manifest.json", new Uint8Array()],
      ["lookups-1.json", new Uint8Array()],
    ]);
    expect(loadedBatches(MANIFEST, files)).toEqual(["lookups-1.json", "rules-2.json"]);
  });

  it("names each earlier batch that is neither loaded nor done", () => {
    expect(earlierBatchProblems(MANIFEST, ["rules-2.json"], undefined)).toEqual([{ kind: "earlier-batch-missing", file: "rules-2.json", missing: ["lookups-1.json"] }]);
    expect(earlierBatchProblems(MANIFEST, ["rules-1.json", "rules-2.json"], emptyImportMap(MANIFEST.bundleId, "dev"))).toEqual([
      { kind: "earlier-batch-missing", file: "rules-1.json", missing: ["lookups-1.json"] },
      { kind: "earlier-batch-missing", file: "rules-2.json", missing: ["lookups-1.json"] },
    ]);
  });

  it("accepts an earlier batch that is loaded, or that the import map records as done with the same hash", () => {
    expect(earlierBatchProblems(MANIFEST, ["lookups-1.json", "rules-2.json"], undefined)).toEqual([]);
    const map = addDoneBatch(emptyImportMap(MANIFEST.bundleId, "dev"), done("lookups-1.json"));
    expect(earlierBatchProblems(MANIFEST, ["rules-2.json"], map)).toEqual([]);
  });

  it("refuses an earlier batch that the map records with another hash, or a map of another bundle", () => {
    const changed = addDoneBatch(emptyImportMap(MANIFEST.bundleId, "dev"), done("lookups-1.json", "1"));
    expect(earlierBatchProblems(MANIFEST, ["rules-2.json"], changed)).toHaveLength(1);
    const other = addDoneBatch(emptyImportMap("b-other", "dev"), done("lookups-1.json"));
    expect(earlierBatchProblems(MANIFEST, ["rules-2.json"], other)).toHaveLength(1);
  });

  it("does not check a loaded batch that the map records as done, because the import skips it", () => {
    const map = addDoneBatch(emptyImportMap(MANIFEST.bundleId, "dev"), done("rules-2.json"));
    expect(earlierBatchProblems(MANIFEST, ["rules-2.json"], map)).toEqual([]);
  });
});

// Slice 10 Task 4: an import into an existing scheme is a mode of the later-batch path. The map records the source
// scheme as matched with target "existing".
describe("the scheme of a later batch", () => {
  const key = mappingKey("scheme", MANIFEST.source.schemeId);
  const existing = { key, idKind: "scheme" as const, sourceId: 501, name: "Synth Home Dev", targetId: 88001, how: "matched" as const, target: "existing" as const };

  it("accepts a matched scheme with target existing, before any batch is done", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), existing);
    expect(laterScheme(MANIFEST, map)).toEqual(existing);
  });

  it("refuses a matched scheme without target existing, as slice 7 does", () => {
    const { target: _mark, ...matched } = existing;
    const map = addDoneBatch(addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), matched), done("rules-1.json"));
    expect(laterScheme(MANIFEST, map)).toBeUndefined();
  });

  it("accepts a created scheme only after a batch with a unit of the scheme is done", () => {
    const created = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { ...existing, how: "created", target: undefined });
    expect(laterScheme(MANIFEST, created)).toBeUndefined();
    expect(laterScheme(MANIFEST, addDoneBatch(created, done("rules-1.json")))?.targetId).toBe(88001);
  });

  it("names the scheme that an earlier run created also when no batch is done, and never an existing target", () => {
    const empty = emptyImportMap(MANIFEST.bundleId, "dev");
    expect(createdScheme(MANIFEST, addEntry(empty, { ...existing, how: "created", target: undefined }))?.targetId).toBe(88001);
    expect(createdScheme(MANIFEST, addEntry(empty, existing))).toBeUndefined();
    expect(createdScheme(MANIFEST, empty)).toBeUndefined();
    expect(createdScheme(MANIFEST, { ...addEntry(empty, { ...existing, how: "created", target: undefined }), bundleId: "b-other" })).toBeUndefined();
  });
});
