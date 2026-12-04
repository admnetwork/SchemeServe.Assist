import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../../test/fake-fetch";
import {
  addDoneBatch,
  addEntry,
  declaresEqual,
  emptyImportMap,
  entryOf,
  IMPORT_MAP_FORMAT,
  importMapFile,
  importMapStorageKey,
  isBatchDone,
  loadImportMap,
  mergeImportMaps,
  parseImportMap,
  saveImportMap,
  type ImportMapEntry,
} from "./import-map";
import { mappingKey } from "./mapping";

// Slice 7 Task 10: the import map. Every value here is synthetic.

const insurer: ImportMapEntry = { key: mappingKey("insurer", 9), idKind: "insurer", sourceId: 9, name: "Calder Re", targetId: 1009, how: "created" };
const lookup: ImportMapEntry = { key: mappingKey("lookup", 3), idKind: "lookup", sourceId: 3, name: "Synth Postcodes", targetId: 3, how: "matched" };

describe("the import map", () => {
  it("starts empty for one bundle and one environment", () => {
    const map = emptyImportMap("b-1", "dev");
    expect(map).toEqual({ format: IMPORT_MAP_FORMAT, bundleId: "b-1", environment: "dev", entries: [] });
  });

  it("adds an entry, keeps the same entry once, and refuses another target for the same key", () => {
    const map = addEntry(emptyImportMap("b-1", "dev"), insurer);
    expect(entryOf(map, insurer.key)?.targetId).toBe(1009);
    expect(addEntry(map, insurer).entries).toHaveLength(1);
    expect(() => addEntry(map, { ...insurer, targetId: 1010 })).toThrow();
  });

  it("declares a source id equal only when its entry has the same target id", () => {
    const map = addEntry(addEntry(emptyImportMap("b-1", "dev"), insurer), lookup);
    expect(declaresEqual(map, "lookup", 3)).toBe(true);
    expect(declaresEqual(map, "lookup", "3")).toBe(true);
    expect(declaresEqual(map, "insurer", 9)).toBe(false);
    expect(declaresEqual(map, "insurer", 1009)).toBe(false);
  });

  it("saves to browser storage under the bundle id and the environment, and loads it again", () => {
    const storage = fakeStorage();
    const map = addEntry(emptyImportMap("b-1", "dev"), insurer);
    expect(saveImportMap(storage, map)).toBe(true);
    expect(storage.writes).toEqual([importMapStorageKey("b-1", "dev")]);
    expect(importMapStorageKey("b-1", "dev")).not.toBe(importMapStorageKey("b-1", "labs"));
    expect(loadImportMap(storage, "b-1", "dev")).toEqual(map);
    expect(loadImportMap(storage, "b-1", "labs")).toBeUndefined();
    expect(loadImportMap(storage, "b-2", "dev")).toBeUndefined();
  });

  it("gives no map when storage throws, and says that the save failed", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(saveImportMap(broken, emptyImportMap("b-1", "dev"))).toBe(false);
    expect(loadImportMap(broken, "b-1", "dev")).toBeUndefined();
  });

  it("refuses a stored map with a field that is not an id or a name", () => {
    const storage = fakeStorage();
    const map = addEntry(emptyImportMap("b-1", "dev"), insurer);
    storage.setItem(importMapStorageKey("b-1", "dev"), JSON.stringify({ ...map, entries: [{ ...insurer, body: { title: "x" } }] }));
    expect(loadImportMap(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(importMapStorageKey("b-1", "dev"), JSON.stringify({ ...map, extra: 1 }));
    expect(loadImportMap(storage, "b-1", "dev")).toBeUndefined();
    storage.setItem(importMapStorageKey("b-1", "dev"), JSON.stringify({ ...map, entries: [{ ...insurer, targetId: 0 }] }));
    expect(loadImportMap(storage, "b-1", "dev")).toBeUndefined();
  });

  it("downloads as a JSON file that parses to the same map", () => {
    const map = addEntry(addEntry(emptyImportMap("b-1", "dev"), insurer), lookup);
    const file = importMapFile(map);
    expect(file.name).toBe("import-map-b-1-dev.json");
    const parsed = parseImportMap(new TextDecoder().decode(file.bytes));
    expect(parsed).toEqual(map);
    expect(Object.keys(parsed?.entries[0] ?? {}).sort()).toEqual(["how", "idKind", "key", "name", "sourceId", "targetId"]);
  });

  it("refuses text that is not an import map", () => {
    expect(parseImportMap("{")).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ format: { name: "other", version: 1 }, bundleId: "b", environment: "dev", entries: [] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ format: IMPORT_MAP_FORMAT, bundleId: "b", environment: "moon", entries: [] }))).toBeUndefined();
  });
});

// Slice 7 Task 12: the map records each batch that a run completed, by its file name and the SHA-256 of its manifest
// entry, so that a later session knows what is done. The field is optional, so a map of version 1 with no batches
// still loads.
describe("the done batches of the import map (Task 12)", () => {
  const rules = { file: "rules-1.json", sha256: "a".repeat(64) };

  it("records a batch as done once, by file name and hash", () => {
    const map = addDoneBatch(addDoneBatch(emptyImportMap("b-1", "dev"), rules), rules);
    expect(map.batches).toEqual([rules]);
    expect(isBatchDone(map, rules)).toBe(true);
    expect(isBatchDone(map, { ...rules, sha256: "b".repeat(64) })).toBe(false);
    expect(isBatchDone(map, { ...rules, file: "rules-2.json" })).toBe(false);
    expect(isBatchDone(emptyImportMap("b-1", "dev"), rules)).toBe(false);
  });

  it("keeps the done batches through browser storage and the file", () => {
    const storage = fakeStorage();
    const map = addDoneBatch(addEntry(emptyImportMap("b-1", "dev"), insurer), rules);
    expect(saveImportMap(storage, map)).toBe(true);
    expect(loadImportMap(storage, "b-1", "dev")).toEqual(map);
    expect(parseImportMap(new TextDecoder().decode(importMapFile(map).bytes))).toEqual(map);
  });

  it("reads a map of version 1 with no done batches", () => {
    const text = JSON.stringify({ format: IMPORT_MAP_FORMAT, bundleId: "b-1", environment: "dev", entries: [insurer] });
    expect(parseImportMap(text)?.batches).toBeUndefined();
    expect(IMPORT_MAP_FORMAT.version).toBe(1);
  });

  it("refuses a done batch with a field that the map does not define, with no hash, or two times", () => {
    const base = { format: IMPORT_MAP_FORMAT, bundleId: "b-1", environment: "dev", entries: [] };
    expect(parseImportMap(JSON.stringify({ ...base, batches: [{ ...rules, units: 3 }] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ ...base, batches: [{ file: "rules-1.json" }] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ ...base, batches: [rules, rules] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ ...base, batches: "rules-1.json" }))).toBeUndefined();
  });

  it("merges a loaded map into the stored map, and refuses another target for one key or another bundle", () => {
    const stored = addEntry(emptyImportMap("b-1", "dev"), insurer);
    const loaded = addDoneBatch(addEntry(emptyImportMap("b-1", "dev"), lookup), rules);
    const merged = mergeImportMaps(stored, loaded);
    expect(merged?.entries.map(({ key }) => key)).toEqual([insurer.key, lookup.key]);
    expect(merged?.batches).toEqual([rules]);
    expect(mergeImportMaps(stored, addEntry(emptyImportMap("b-1", "dev"), { ...insurer, targetId: 1010 }))).toBeUndefined();
    expect(mergeImportMaps(stored, emptyImportMap("b-2", "dev"))).toBeUndefined();
    expect(mergeImportMaps(stored, emptyImportMap("b-1", "labs"))).toBeUndefined();
  });
});

// Review O4 of Task 12: one batch file with two hashes is a conflict.
describe("a done batch with another hash", () => {
  const rules = { file: "rules-1.json", sha256: "a".repeat(64) };
  const other = { file: "rules-1.json", sha256: "b".repeat(64) };

  it("refuses a second hash for one file, in the map and in a merge", () => {
    const map = addDoneBatch(emptyImportMap("b-1", "dev"), rules);
    expect(() => addDoneBatch(map, other)).toThrow();
    expect(mergeImportMaps(map, addDoneBatch(emptyImportMap("b-1", "dev"), other))).toBeUndefined();
  });
});

// Slice 10 Task 4: the optional mark target "existing" on the scheme entry of an import into an existing scheme. The
// format stays version 1.
describe("the existing-target mark", () => {
  const scheme: ImportMapEntry = { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home Dev", targetId: 88001, how: "matched", target: "existing" };
  const base = { format: IMPORT_MAP_FORMAT, bundleId: "b-1", environment: "dev" };

  it("loads a map from slice 7 with no target field", () => {
    const map = parseImportMap(JSON.stringify({ ...base, entries: [insurer, { ...scheme, how: "created", target: undefined }] }));
    expect(map?.entries.map(({ key }) => key)).toEqual([insurer.key, scheme.key]);
    expect(map?.entries.every((entry) => entry.target === undefined && !Object.hasOwn(entry, "target"))).toBe(true);
  });

  it("keeps the mark through a save and a load, and through addEntry", () => {
    const map = addEntry(emptyImportMap("b-1", "dev"), scheme);
    expect(entryOf(map, scheme.key)?.target).toBe("existing");
    const read = parseImportMap(new TextDecoder().decode(importMapFile(map).bytes));
    expect(read && entryOf(read, scheme.key)).toEqual(scheme);
  });

  it("refuses any other value of target, and the mark on an entry that is not a matched scheme", () => {
    expect(parseImportMap(JSON.stringify({ ...base, entries: [{ ...scheme, target: "new" }] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ ...base, entries: [{ ...scheme, how: "created" }] }))).toBeUndefined();
    expect(parseImportMap(JSON.stringify({ ...base, entries: [{ ...insurer, how: "matched", target: "existing" }] }))).toBeUndefined();
  });
});
