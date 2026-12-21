import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../../test/fake-fetch";
import {
  addDoneBatch,
  addEntry,
  addPostedRating,
  declaresEqual,
  emptyImportMap,
  entryOf,
  IMPORT_MAP_FORMAT,
  importMapFile,
  importMapStorageKey,
  incompleteImports,
  isBatchDone,
  loadImportMap,
  mergeImportMaps,
  parseImportMap,
  postedRatingOf,
  replacePostedRating,
  saveImportMap,
  withTotal,
  type ImportMap,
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

// Slice 2a Task 16: the optional batch total of the bundle, and the scan for an import of a scheme that did not finish.
// The format stays version 1.
describe("the batch total and an import that did not finish", () => {
  const scheme: ImportMapEntry = { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home Dev", targetId: 88001, how: "created" };
  const batch = (n: number) => ({ file: `rules-${n}.json`, sha256: String(n).repeat(64) });
  const withBatches = (map: ImportMap, count: number) => Array.from({ length: count }, (_, at) => batch(at + 1)).reduce(addDoneBatch, map);
  const mapOf = (bundleId: string, environment: "dev" | "labs", done: number, total?: number) => {
    const map = withBatches(addEntry(emptyImportMap(bundleId, environment), scheme), done);
    return total === undefined ? map : withTotal(map, total);
  };

  it("keeps the total through a save and a load, addEntry, addDoneBatch, and a merge", () => {
    const map = withTotal(emptyImportMap("b-1", "dev"), 3);
    expect(map.total).toBe(3);
    const grown = addDoneBatch(addEntry(map, insurer), batch(1));
    expect(grown.total).toBe(3);
    expect(parseImportMap(new TextDecoder().decode(importMapFile(grown).bytes))).toEqual(grown);
    expect(mergeImportMaps(emptyImportMap("b-1", "dev"), grown)?.total).toBe(3);
    expect(mergeImportMaps(grown, emptyImportMap("b-1", "dev"))?.total).toBe(3);
  });

  it("refuses a merge of two maps with different totals", () => {
    expect(mergeImportMaps(withTotal(emptyImportMap("b-1", "dev"), 3), withTotal(emptyImportMap("b-1", "dev"), 4))).toBeUndefined();
  });

  it("loads a map with no total, and refuses a total that is not a whole number from 1", () => {
    const base = { format: IMPORT_MAP_FORMAT, bundleId: "b-1", environment: "dev", entries: [] };
    const old = parseImportMap(JSON.stringify(base));
    expect(old && Object.hasOwn(old, "total")).toBe(false);
    for (const total of [0, -1, 1.5, "3", null]) expect(parseImportMap(JSON.stringify({ ...base, total }))).toBeUndefined();
  });

  it("finds the import of the open scheme on this environment when its done batches are fewer than the total", () => {
    const storage = fakeStorage();
    saveImportMap(storage, mapOf("b-partial", "dev", 1, 3));
    expect(incompleteImports(storage, "dev", 88001)).toEqual([{ bundleId: "b-partial", done: 1, total: 3 }]);
  });

  it("finds nothing for a complete import, a map with no total, another scheme, or another environment", () => {
    const storage = fakeStorage();
    saveImportMap(storage, mapOf("b-complete", "dev", 3, 3));
    saveImportMap(storage, mapOf("b-old", "dev", 1));
    saveImportMap(storage, mapOf("b-labs", "labs", 1, 3));
    storage.setItem("assist.other", "not a map");
    storage.setItem(importMapStorageKey("b-bad", "dev"), "{");
    expect(incompleteImports(storage, "dev", 88001)).toEqual([]);
    expect(incompleteImports(storage, "dev", 88002)).toEqual([]);
    expect(incompleteImports(storage, "labs", 88001)).toEqual([{ bundleId: "b-labs", done: 1, total: 3 }]);
  });

  it("finds nothing when there is no storage, the storage cannot list its keys, or it throws", () => {
    expect(incompleteImports(null, "dev", 88001)).toEqual([]);
    expect(incompleteImports({ getItem: () => null }, "dev", 88001)).toEqual([]);
    const throwing = {
      get length(): number {
        throw new Error("blocked");
      },
      key: () => null,
      getItem: () => null,
    };
    expect(incompleteImports(throwing, "dev", 88001)).toEqual([]);
  });
});

// Slice 12 Task 10: the map records the id of each rating that the import posted, so that a run again skips it.
describe("the posted ratings of the import map", () => {
  const start = emptyImportMap("b-ratings", "dev");

  it("records the new rating id of a source rating, and gives it back", () => {
    const map = addPostedRating(start, { sourceId: 6101, targetId: 8801 });
    expect(postedRatingOf(map, 6101)).toBe(8801);
    expect(postedRatingOf(map, "6101")).toBe(8801);
    expect(postedRatingOf(map, 6102)).toBeUndefined();
    expect(postedRatingOf(start, 6101)).toBeUndefined();
  });

  it("gives the same map for the same rating again, and throws for another id of the same source rating", () => {
    const map = addPostedRating(start, { sourceId: 6101, targetId: 8801 });
    expect(addPostedRating(map, { sourceId: 6101, targetId: 8801 })).toBe(map);
    expect(() => addPostedRating(map, { sourceId: 6101, targetId: 8802 })).toThrow();
  });

  // Slice 12 Task 10g: a posted rating that is not live gets the id of the live rating with its content.
  it("replaces the id of a posted rating only when the map holds the id that is not live", () => {
    const map = addPostedRating(start, { sourceId: 6101, targetId: 8801 });
    const moved = replacePostedRating(map, { sourceId: 6101, targetId: 8805 }, 8801);
    expect(postedRatingOf(moved, 6101)).toBe(8805);
    expect(moved.postedRatings).toHaveLength(1);
    expect(replacePostedRating(moved, { sourceId: 6101, targetId: 8805 }, 8801)).toBe(moved);
    expect(() => replacePostedRating(map, { sourceId: 6101, targetId: 8805 }, 8802)).toThrow();
    expect(postedRatingOf(replacePostedRating(start, { sourceId: 6102, targetId: 8806 }, 8801), 6102)).toBe(8806);
  });

  it("keeps the posted ratings through a save and a load, and in the file", () => {
    const map = addPostedRating(start, { sourceId: 6101, targetId: 8801 });
    const storage = fakeStorage();
    expect(saveImportMap(storage, map)).toBe(true);
    expect(loadImportMap(storage, "b-ratings", "dev")).toEqual(map);
    expect(parseImportMap(new TextDecoder().decode(importMapFile(map).bytes))).toEqual(map);
  });

  it("refuses a map with a posted rating in another form", () => {
    const text = (postedRatings: unknown) => JSON.stringify({ ...start, postedRatings });
    expect(parseImportMap(text([{ sourceId: 6101, targetId: 0 }]))).toBeUndefined();
    expect(parseImportMap(text([{ sourceId: 6101, targetId: 8801, body: {} }]))).toBeUndefined();
    expect(parseImportMap(text([{ sourceId: 6101, targetId: 8801 }, { sourceId: 6101, targetId: 8802 }]))).toBeUndefined();
    expect(parseImportMap(text({}))).toBeUndefined();
  });

  it("merges the posted ratings of a loaded map, and refuses another id for one source rating", () => {
    const stored = addPostedRating(start, { sourceId: 6101, targetId: 8801 });
    const loaded = addPostedRating(start, { sourceId: 6102, targetId: 8802 });
    expect(postedRatingOf(mergeImportMaps(stored, loaded) ?? start, 6102)).toBe(8802);
    expect(mergeImportMaps(stored, addPostedRating(start, { sourceId: 6101, targetId: 8809 }))).toBeUndefined();
  });
});
