import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../../test/fake-fetch";
import {
  addEntry,
  declaresEqual,
  emptyImportMap,
  entryOf,
  IMPORT_MAP_FORMAT,
  importMapFile,
  importMapStorageKey,
  loadImportMap,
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
