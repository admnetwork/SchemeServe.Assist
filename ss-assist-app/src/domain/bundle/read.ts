import { unzipSync } from "fflate";
import { MANIFEST_FILE, type Manifest, type SourceId } from "./types";

// Load the files of a bundle for import. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 6.
// The person gives one zip, or the JSON files of the bundle. summary.md and other Markdown files are left out, because
// checkBundle checks only the files that the manifest lists. The bytes stay in memory only. Nothing here sends a file
// or writes it to browser storage.

// A file as the browser gives it. A File is one.
export type LoadedFile = { name: string; arrayBuffer(): Promise<ArrayBuffer> };

// Why the load refused the files, before any check against the manifest:
// - none: no file.
// - kind: a file that is not a zip, a JSON file, or a Markdown file.
// - zip-with-others: a zip with another file, or two zips.
// - same-name: two files with one name.
// - bad-zip: the zip could not be opened.
// - unreadable: the browser could not read a file.
// - rating-files: the files of the ratings that an import gave, and no manifest (slice 19 Task 8, P18).
// - rating-files-with-others: the list of the rating files beside a zip or JSON files, which can be a bundle.
// - too-large: the JSON files of the zip are larger than the limit when unzipped.
export type LoadRefusal = "none" | "kind" | "zip-with-others" | "same-name" | "bad-zip" | "unreadable" | "too-large" | "rating-files" | "rating-files-with-others";

// The list that is in each zip of rating files. rating-files-step.ts makes the zip.
export const RATING_LIST_FILE = "rating-files.csv";

// The most bytes that the JSON files of one zip may hold when unzipped. The limit stops a zip that unzips to more than the
// browser can hold. The export recommends the zip up to the same limit (recommendShape in shape.ts).
export const ZIP_READ_MAX_BYTES = 512 * 1024 * 1024;

export type ReadOptions = { maxZipBytes?: number };

export type BundleRead = { ok: true; files: Map<string, Uint8Array> } | { ok: false; refusal: LoadRefusal };

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

// The last part of a path in a zip. An export zip has no folder, but a person can zip the folder of the files.
function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

async function bytesOf(file: LoadedFile): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return undefined;
  }
}

// The JSON files of a zip by their base names. Folders, the metadata folder of macOS, and other files are left out.
// The filter sums the unzipped size that the zip states for each JSON file. Past the limit, it unzips no more files.
function unzipJson(bytes: Uint8Array, maxBytes: number): BundleRead {
  let entries: Record<string, Uint8Array>;
  let total = 0;
  let hasRatingList = false;
  try {
    entries = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (baseName(name) === RATING_LIST_FILE) hasRatingList = true;
        if (name.endsWith("/") || name.startsWith("__MACOSX/") || extension(name) !== "json") return false;
        total += originalSize;
        return total <= maxBytes;
      },
    });
  } catch {
    return { ok: false, refusal: "bad-zip" };
  }
  if (total > maxBytes) return { ok: false, refusal: "too-large" };
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(entries)) {
    const name = baseName(path);
    if (files.has(name)) return { ok: false, refusal: "same-name" };
    files.set(name, data);
  }
  if (hasRatingList && !files.has(MANIFEST_FILE)) return { ok: false, refusal: "rating-files" };
  return { ok: true, files };
}

// Read the files of a bundle: one zip, or the JSON files with an optional summary.md.
// It keeps one copy of the bytes of each JSON file. The bytes of a zip go after the unzip.
export async function readBundleFiles(list: readonly LoadedFile[], { maxZipBytes = ZIP_READ_MAX_BYTES }: ReadOptions = {}): Promise<BundleRead> {
  if (list.length === 0) return { ok: false, refusal: "none" };
  const kinds = list.map((file) => extension(file.name));
  if (list.some(({ name }) => name === RATING_LIST_FILE)) return { ok: false, refusal: kinds.includes("zip") || kinds.includes("json") ? "rating-files-with-others" : "rating-files" };
  if (kinds.some((kind) => kind !== "zip" && kind !== "json" && kind !== "md")) return { ok: false, refusal: "kind" };
  if (kinds.includes("zip")) {
    if (list.length > 1) return { ok: false, refusal: "zip-with-others" };
    const bytes = await bytesOf(list[0]);
    if (!bytes) return { ok: false, refusal: "unreadable" };
    return unzipJson(bytes, maxZipBytes);
  }
  const names = new Set<string>();
  for (const file of list) {
    if (names.has(file.name)) return { ok: false, refusal: "same-name" };
    names.add(file.name);
  }
  const files = new Map<string, Uint8Array>();
  for (const file of list) {
    if (extension(file.name) !== "json") continue;
    const bytes = await bytesOf(file);
    if (!bytes) return { ok: false, refusal: "unreadable" };
    files.set(file.name, bytes);
  }
  return { ok: true, files };
}

// The format name and version that manifest.json states, so that the panel can name an unknown version.
// It gives undefined when there is no manifest, or it is not a JSON object.
export function manifestFormat(files: { get(name: string): Uint8Array | undefined }): { name: unknown; version: unknown } | undefined {
  const bytes = files.get(MANIFEST_FILE);
  if (!bytes) return undefined;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    const format = (value as Record<string, unknown>).format;
    if (typeof format !== "object" || format === null) return { name: undefined, version: undefined };
    const { name, version } = format as Record<string, unknown>;
    return { name, version };
  } catch {
    return undefined;
  }
}

// True when manifest.json has the origin of a built bundle, also when Assist cannot use the manifest (slice 11 Task 15).
export function saysBuilt(files: { get(name: string): Uint8Array | undefined }): boolean {
  const bytes = files.get(MANIFEST_FILE);
  if (!bytes) return false;
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes)) as { origin?: { kind?: unknown } } | null;
    return value?.origin?.kind === "built";
  } catch {
    return false;
  }
}

// A lookup that the export split into parts. Every batch that holds a part must load in the same import, because
// POST /datalookups creates the lookup from one body. `name` comes from the references of the manifest.
export type SplitLookup = { sourceId: SourceId; name: string | undefined; parts: number; batches: string[] };

// Each split lookup of the manifest, with the batches of its group in the order of the manifest.
export function splitLookups(manifest: Manifest): SplitLookup[] {
  const groups = new Map<string, SplitLookup>();
  for (const unit of manifest.units) {
    if (unit.kind !== "lookup" || unit.parts === undefined) continue;
    const key = JSON.stringify([typeof unit.sourceId, unit.sourceId]);
    let group = groups.get(key);
    if (!group) {
      const reference = manifest.references.find((item) => item.kind === "lookup" && item.sourceId === unit.sourceId);
      group = { sourceId: unit.sourceId, name: reference?.name, parts: unit.parts, batches: [] };
      groups.set(key, group);
    }
    if (!group.batches.includes(unit.batch)) group.batches.push(unit.batch);
  }
  return [...groups.values()];
}
