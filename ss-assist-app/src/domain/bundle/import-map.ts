import { isEnvironmentName, type EnvironmentName } from "../environments";
import { ID_KINDS, type IdKind, type SourceId } from "./types";

// The import map, slice 7 Task 10. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, "Architecture
// decisions" (the import map is per bundle) and Task 10. Spec: Nic's answer of 2026-11-30, "Failure part way".
// For one bundle and one target environment, the map gives the target id of each source item that the import created
// or matched. Each entry holds the mapping key, the id kind, the source id, the name, the target id, and how the import
// got it. The map holds ids and names only, never a record body, so it can go to browser storage and to a file.
// A step adds each new id at once, before its next write, so that a second run continues and creates nothing again.
// Tasks 11, 12, and 14 read the target ids from it.

export const IMPORT_MAP_FORMAT = { name: "schemeserve-assist-import-map", version: 1 } as const;

// - created: the import created the item on the target.
// - matched: the mapping review matched the item to a target item, or the person picked one.
export type ImportMapHow = "created" | "matched";

export type ImportMapEntry = {
  // The mapping key of the item (mappingKey in mapping.ts).
  key: string;
  idKind: IdKind;
  // Null for an item that the bundle names by name only, such as a reference-only lookup with no source id.
  sourceId: SourceId | null;
  name: string;
  targetId: number;
  how: ImportMapHow;
};

export type ImportMap = { format: typeof IMPORT_MAP_FORMAT; bundleId: string; environment: EnvironmentName; entries: ImportMapEntry[] };

// The part of Storage that the map uses. Each call can throw, for example in a private window.
export type MapStorage = Pick<Storage, "getItem" | "setItem">;

// The longest name and key that the map keeps. A longer value is not an id or a name of the bundle.
const MAX_TEXT = 4000;
const MAX_ID = 2_147_483_647;

export function emptyImportMap(bundleId: string, environment: EnvironmentName): ImportMap {
  return { format: IMPORT_MAP_FORMAT, bundleId, environment, entries: [] };
}

export function entryOf(map: ImportMap, key: string): ImportMapEntry | undefined {
  return map.entries.find((entry) => entry.key === key);
}

// A map with the entry added. The same entry again gives the same map. Another target id for a key that the map has
// throws, because the map never moves an item to another target.
export function addEntry(map: ImportMap, entry: ImportMapEntry): ImportMap {
  const found = entryOf(map, entry.key);
  if (found) {
    if (found.targetId !== entry.targetId) throw new Error(`The import map already names another target for ${entry.key}.`);
    return map;
  }
  return { ...map, entries: [...map.entries, { key: entry.key, idKind: entry.idKind, sourceId: entry.sourceId, name: entry.name, targetId: entry.targetId, how: entry.how }] };
}

// True when the map says that the target id of the source id of this kind is equal to the source id. This is the
// exception of rule 4 of "Id switching, for every task". A number and the same digits as text are the same id here,
// because a write body can hold the id in either form.
export function declaresEqual(map: ImportMap, idKind: IdKind, value: SourceId): boolean {
  const text = String(value);
  return map.entries.some((entry) => entry.idKind === idKind && entry.sourceId !== null && String(entry.sourceId) === text && String(entry.targetId) === text);
}

export function importMapStorageKey(bundleId: string, environment: EnvironmentName): string {
  return `assist.import-map.${environment}.${bundleId}`;
}

// Save the map. False when the storage refused it. The caller says so, and offers the download.
export function saveImportMap(storage: MapStorage | null, map: ImportMap): boolean {
  if (!storage) return false;
  try {
    storage.setItem(importMapStorageKey(map.bundleId, map.environment), JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

// The map of the bundle and the environment, or undefined when storage has none, cannot be read, or holds a value
// that is not an import map of this bundle and environment.
export function loadImportMap(storage: MapStorage | null, bundleId: string, environment: EnvironmentName): ImportMap | undefined {
  if (!storage) return undefined;
  let text: string | null;
  try {
    text = storage.getItem(importMapStorageKey(bundleId, environment));
  } catch {
    return undefined;
  }
  if (text === null) return undefined;
  const map = parseImportMap(text);
  return map && map.bundleId === bundleId && map.environment === environment ? map : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(value, key));
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

const ENTRY_KEYS = ["key", "idKind", "sourceId", "name", "targetId", "how"] as const;
const ID_KIND_SET: ReadonlySet<string> = new Set(ID_KINDS);

function toEntry(value: unknown): ImportMapEntry | undefined {
  if (!isObject(value) || !hasOnly(value, ENTRY_KEYS)) return undefined;
  const { key, idKind, sourceId, name, targetId, how } = value;
  if (!isText(key) || key === "" || typeof idKind !== "string" || !ID_KIND_SET.has(idKind) || !isText(name)) return undefined;
  if (sourceId !== null && !(typeof sourceId === "number" && Number.isSafeInteger(sourceId)) && !isText(sourceId)) return undefined;
  if (typeof targetId !== "number" || !Number.isInteger(targetId) || targetId < 1 || targetId > MAX_ID) return undefined;
  if (how !== "created" && how !== "matched") return undefined;
  return { key, idKind: idKind as IdKind, sourceId, name, targetId, how };
}

// Read an import map from JSON text, from storage or from a file. Any field that the map does not define refuses the
// whole map, so that no record data can come in this way. Two entries with one key refuse it too.
export function parseImportMap(text: string): ImportMap | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(value) || !hasOnly(value, ["format", "bundleId", "environment", "entries"])) return undefined;
  const { format, bundleId, environment, entries } = value;
  if (!isObject(format) || format.name !== IMPORT_MAP_FORMAT.name || format.version !== IMPORT_MAP_FORMAT.version) return undefined;
  if (!isText(bundleId) || bundleId === "" || !isEnvironmentName(environment) || !Array.isArray(entries)) return undefined;
  const list: ImportMapEntry[] = [];
  const keys = new Set<string>();
  for (const item of entries) {
    const entry = toEntry(item);
    if (!entry || keys.has(entry.key)) return undefined;
    keys.add(entry.key);
    list.push(entry);
  }
  return { format: IMPORT_MAP_FORMAT, bundleId, environment, entries: list };
}

// The map as a file to download. A later session on another machine can load it (Task 12).
export function importMapFile(map: ImportMap): { name: string; bytes: Uint8Array } {
  const safe = map.bundleId.replace(/[^A-Za-z0-9_-]/g, "_");
  return { name: `import-map-${safe}-${map.environment}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(map, null, 2)}\n`) };
}
