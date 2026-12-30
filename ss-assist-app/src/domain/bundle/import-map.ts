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
  // Slice 10 Task 4: "existing" on the scheme entry when the person chose an existing scheme of the target as the
  // target of the bundle. Only a matched scheme entry has it. A map without it, from slice 7, still loads.
  target?: ImportMapTarget;
};

export type ImportMapTarget = "existing";

// A batch that a run completed (Task 12): the file name and the SHA-256 of its manifest entry. A later session skips it.
export type DoneBatch = { file: string; sha256: string };

// Slice 10 Task 16: a question name that the person mapped to a question of the published set of an existing target
// scheme, with that scheme. A question name is scheme configuration, not case or client data (question-name-choices.ts).
export type SavedQuestionName = { schemeId: number; name: string; target: string };

// Slice 12 Task 10: a rating that the import posted: the source rating id of the bundle and the id of the new rating on
// the target. A run again skips a rating that the map holds.
export type PostedRating = { sourceId: SourceId; targetId: number };

// `batches` is optional, so that a map of version 1 from before Task 12 still loads. `questionNames` is optional for the
// same reason (slice 10 Task 16). The format stays version 1.
// `total` is the number of batch files in the manifest of the bundle (slice 2a Task 16). It is optional, so that a map
// from before slice 2a still loads. A map with no total never says that an import did not finish.
export type ImportMap = {
  format: typeof IMPORT_MAP_FORMAT;
  bundleId: string;
  environment: EnvironmentName;
  entries: ImportMapEntry[];
  batches?: DoneBatch[];
  total?: number;
  questionNames?: SavedQuestionName[];
  // Slice 10 Task 18: the new name of each question of an added page whose name the target set has, with the target
  // scheme. Optional for the same reason (add-pages.ts).
  pageRenames?: SavedQuestionName[];
  // Slice 12 Task 10: optional for the same reason.
  postedRatings?: PostedRating[];
};

// The part of Storage that the map uses. Each call can throw, for example in a private window.
export type MapStorage = Pick<Storage, "getItem" | "setItem">;

// The longest name and key that the map keeps. A longer value is not an id or a name of the bundle.
const MAX_TEXT = 4000;
const MAX_ID = 2_147_483_647;

export function emptyImportMap(bundleId: string, environment: EnvironmentName): ImportMap {
  return { format: IMPORT_MAP_FORMAT, bundleId, environment, entries: [] };
}

// The map with the batch total of the bundle: the number of batch files in its manifest.
export function withTotal(map: ImportMap, total: number): ImportMap {
  return map.total === total ? map : { ...map, total };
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
  const copy: ImportMapEntry = { key: entry.key, idKind: entry.idKind, sourceId: entry.sourceId, name: entry.name, targetId: entry.targetId, how: entry.how };
  if (entry.target !== undefined) copy.target = entry.target;
  return { ...map, entries: [...map.entries, copy] };
}

// The map with the batch recorded as done. A batch that the map has already gives the same map. Another hash for a file
// that the map has throws, because one file has one hash (review O4).
export function addDoneBatch(map: ImportMap, batch: DoneBatch): ImportMap {
  if (isBatchDone(map, batch)) return map;
  if ((map.batches ?? []).some(({ file }) => file === batch.file)) throw new Error(`The import map already records ${batch.file} with another hash.`);
  return { ...map, batches: [...(map.batches ?? []), { file: batch.file, sha256: batch.sha256 }] };
}

// The id of the new rating that the import posted for the source rating, or undefined. A number and the same digits as
// text are the same id here.
export function postedRatingOf(map: ImportMap, sourceId: SourceId): number | undefined {
  return (map.postedRatings ?? []).find((posted) => String(posted.sourceId) === String(sourceId))?.targetId;
}

// The source rating of a rating that the import posted, or undefined (review O1 of Task 10).
export function postedSourceOf(map: ImportMap, ratingId: number): SourceId | undefined {
  return (map.postedRatings ?? []).find((posted) => posted.targetId === ratingId)?.sourceId;
}

// The map with the posted rating added. The same rating again gives the same map. Another id for a source rating that
// the map has throws, because the map never moves an item to another target.
export function addPostedRating(map: ImportMap, posted: PostedRating): ImportMap {
  const found = postedRatingOf(map, posted.sourceId);
  if (found !== undefined) {
    if (found !== posted.targetId) throw new Error(`The import map already names another rating for rating ${String(posted.sourceId)}.`);
    return map;
  }
  return { ...map, postedRatings: [...(map.postedRatings ?? []), { sourceId: posted.sourceId, targetId: posted.targetId }] };
}

// Slice 12 Task 10g: the map with the posted rating in place of a posted rating that is not live. `stale` is the id that
// the map holds for the source rating, and the step found that it is not live. A map with no rating for the source
// rating gets the posted rating added. A map that holds another id than `stale` throws, so a change never moves a live
// rating of the map to another id.
export function replacePostedRating(map: ImportMap, posted: PostedRating, stale: number): ImportMap {
  const found = postedRatingOf(map, posted.sourceId);
  if (found === undefined || found === posted.targetId) return addPostedRating(map, posted);
  if (found !== stale) throw new Error(`The import map names another rating for rating ${String(posted.sourceId)}.`);
  return {
    ...map,
    postedRatings: (map.postedRatings ?? []).map((item) => (String(item.sourceId) === String(posted.sourceId) ? { sourceId: item.sourceId, targetId: posted.targetId } : item)),
  };
}

// True when the map records the batch as done, with the same file name and the same hash.
export function isBatchDone(map: ImportMap, batch: DoneBatch): boolean {
  return (map.batches ?? []).some((item) => item.file === batch.file && item.sha256 === batch.sha256);
}

// True when the map records every batch of the bundle as done. With no batch total, Assist cannot tell, so it is false.
export function allBatchesDone(map: ImportMap): boolean {
  return map.total !== undefined && (map.batches?.length ?? 0) >= map.total;
}

// The stored map with the entries and the done batches of a loaded map added (Task 12: the person loads the downloaded
// file in a new session). Undefined when the maps are of another bundle or environment, name another target for one
// key, name another hash for one batch file, or give two different batch totals. A total in one map only is kept.
export function mergeImportMaps(stored: ImportMap, loaded: ImportMap): ImportMap | undefined {
  if (stored.bundleId !== loaded.bundleId || stored.environment !== loaded.environment) return undefined;
  if (stored.total !== undefined && loaded.total !== undefined && stored.total !== loaded.total) return undefined;
  let map = stored.total === undefined && loaded.total !== undefined ? withTotal(stored, loaded.total) : stored;
  try {
    for (const entry of loaded.entries) map = addEntry(map, entry);
    for (const batch of loaded.batches ?? []) map = addDoneBatch(map, batch);
    for (const posted of loaded.postedRatings ?? []) map = addPostedRating(map, posted);
  } catch {
    return undefined;
  }
  // Slice 10 Task 16: the stored choice of a question name stays. The person can change it in the review.
  const added = (loaded.questionNames ?? []).filter((item) => !(map.questionNames ?? []).some(({ schemeId, name }) => schemeId === item.schemeId && name === item.name));
  if (added.length > 0) map = { ...map, questionNames: [...(map.questionNames ?? []), ...added] };
  // Slice 10 Task 18: the stored new name of a question stays too.
  const renames = (loaded.pageRenames ?? []).filter((item) => !(map.pageRenames ?? []).some(({ schemeId, name }) => schemeId === item.schemeId && name === item.name));
  if (renames.length > 0) map = { ...map, pageRenames: [...(map.pageRenames ?? []), ...renames] };
  return map;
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

function hasOnly(value: Record<string, unknown>, keys: readonly string[], optional: readonly string[] = []): boolean {
  return Object.keys(value).every((key) => keys.includes(key) || optional.includes(key)) && keys.every((key) => Object.hasOwn(value, key));
}

function toBatches(value: unknown): DoneBatch[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: DoneBatch[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ["file", "sha256"])) return undefined;
    const { file, sha256 } = item;
    if (!isText(file) || file === "" || !isText(sha256) || sha256 === "") return undefined;
    if (list.some((batch) => batch.file === file)) return undefined;
    list.push({ file, sha256 });
  }
  return list;
}

function toQuestionNames(value: unknown): SavedQuestionName[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: SavedQuestionName[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ["schemeId", "name", "target"])) return undefined;
    const { schemeId, name, target } = item;
    if (typeof schemeId !== "number" || !Number.isInteger(schemeId) || schemeId < 1 || schemeId > MAX_ID) return undefined;
    if (!isText(name) || name === "" || !isText(target) || target === "") return undefined;
    if (list.some((saved) => saved.schemeId === schemeId && saved.name === name)) return undefined;
    list.push({ schemeId, name, target });
  }
  return list;
}

function toPostedRatings(value: unknown): PostedRating[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: PostedRating[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ["sourceId", "targetId"])) return undefined;
    const { sourceId, targetId } = item;
    if (!(typeof sourceId === "number" && Number.isSafeInteger(sourceId)) && !(isText(sourceId) && sourceId !== "")) return undefined;
    if (typeof targetId !== "number" || !Number.isInteger(targetId) || targetId < 1 || targetId > MAX_ID) return undefined;
    if (list.some((posted) => String(posted.sourceId) === String(sourceId))) return undefined;
    list.push({ sourceId, targetId });
  }
  return list;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

const ENTRY_KEYS = ["key", "idKind", "sourceId", "name", "targetId", "how"] as const;
const ID_KIND_SET: ReadonlySet<string> = new Set(ID_KINDS);

function toEntry(value: unknown): ImportMapEntry | undefined {
  if (!isObject(value) || !hasOnly(value, ENTRY_KEYS, ["target"])) return undefined;
  const { key, idKind, sourceId, name, targetId, how, target } = value;
  if (!isText(key) || key === "" || typeof idKind !== "string" || !ID_KIND_SET.has(idKind) || !isText(name)) return undefined;
  if (sourceId !== null && !(typeof sourceId === "number" && Number.isSafeInteger(sourceId)) && !isText(sourceId)) return undefined;
  if (typeof targetId !== "number" || !Number.isInteger(targetId) || targetId < 1 || targetId > MAX_ID) return undefined;
  if (how !== "created" && how !== "matched") return undefined;
  if (target === undefined) return { key, idKind: idKind as IdKind, sourceId, name, targetId, how };
  // Only the matched scheme entry of an import into an existing scheme has the mark.
  if (target !== "existing" || how !== "matched" || idKind !== "scheme") return undefined;
  return { key, idKind, sourceId, name, targetId, how, target };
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
  if (!isObject(value) || !hasOnly(value, ["format", "bundleId", "environment", "entries"], ["batches", "total", "questionNames", "pageRenames", "postedRatings"])) return undefined;
  const { format, bundleId, environment, entries, total } = value;
  if (total !== undefined && !(typeof total === "number" && Number.isInteger(total) && total >= 1 && total <= MAX_ID)) return undefined;
  const batches = value.batches === undefined ? undefined : toBatches(value.batches);
  if (value.batches !== undefined && !batches) return undefined;
  const questionNames = value.questionNames === undefined ? undefined : toQuestionNames(value.questionNames);
  if (value.questionNames !== undefined && !questionNames) return undefined;
  const pageRenames = value.pageRenames === undefined ? undefined : toQuestionNames(value.pageRenames);
  if (value.pageRenames !== undefined && !pageRenames) return undefined;
  const postedRatings = value.postedRatings === undefined ? undefined : toPostedRatings(value.postedRatings);
  if (value.postedRatings !== undefined && !postedRatings) return undefined;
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
  return { format: IMPORT_MAP_FORMAT, bundleId, environment, entries: list, ...(batches ? { batches } : {}), ...(total !== undefined ? { total } : {}), ...(questionNames ? { questionNames } : {}), ...(pageRenames ? { pageRenames } : {}), ...(postedRatings ? { postedRatings } : {}) };
}

// An import of the open scheme that did not finish (slice 2a Task 16): its bundle, its done batches, and its total.
export type IncompleteImport = { bundleId: string; done: number; total: number };

// The part of Storage that the scan uses. A storage that cannot list its keys gives no result.
export type ScanStorage = Pick<Storage, "getItem"> & Partial<Pick<Storage, "length" | "key">>;

// Each import map of this environment in browser storage that has a scheme entry with the target id of the open scheme,
// a batch total, and fewer done batches than the total. The rules view knows the scheme id, not the bundle id, so it
// scans every key of this environment. A map with no total, or one that does not parse, gives nothing.
export function incompleteImports(storage: ScanStorage | null, environment: EnvironmentName, schemeId: number): IncompleteImport[] {
  if (!storage || typeof storage.key !== "function") return [];
  const prefix = `assist.import-map.${environment}.`;
  const found: IncompleteImport[] = [];
  try {
    const count = storage.length ?? 0;
    const keys: string[] = [];
    for (let at = 0; at < count; at += 1) {
      const key = storage.key(at);
      if (key !== null && key.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys.sort()) {
      const text = storage.getItem(key);
      const map = text === null ? undefined : parseImportMap(text);
      if (!map || map.environment !== environment || importMapStorageKey(map.bundleId, environment) !== key || map.total === undefined) continue;
      if (!map.entries.some((entry) => entry.idKind === "scheme" && entry.targetId === schemeId)) continue;
      const done = map.batches?.length ?? 0;
      if (done < map.total) found.push({ bundleId: map.bundleId, done, total: map.total });
    }
  } catch {
    return [];
  }
  return found;
}

// The map as a file to download. A later session on another machine can load it (Task 12).
export function importMapFile(map: ImportMap): { name: string; bytes: Uint8Array } {
  const safe = map.bundleId.replace(/[^A-Za-z0-9_-]/g, "_");
  return { name: `import-map-${safe}-${map.environment}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(map, null, 2)}\n`) };
}
