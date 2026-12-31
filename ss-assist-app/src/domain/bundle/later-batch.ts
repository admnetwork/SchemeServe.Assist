import { entryOf, isBatchDone, type ImportMap, type ImportMapEntry } from "./import-map";
import { mappingKey } from "./mapping";
import { sourceSchemeId } from "./origin";
import { isExistingTarget } from "./target-scheme";
import type { BundleProblem, Manifest } from "./types";

// A later batch, slice 7 Task 12. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 12, with Nic's
// decisions of 2026-12-01. Spec: rules 14 and 15, and "Batching" points 3 to 5.
// The person starts a later batch with manifest.json and only the batch files to run now. The import map of the
// earlier runs, from browser storage or from its downloaded file, records each batch that a run completed, and gives
// the target id of each item that the earlier batches created or matched. A batch that the map records as done is
// skipped. A loaded batch that depends on a batch that is neither loaded nor done is refused, with the name of each
// missing batch file.

// The batch files of the manifest that are loaded, in the order of the manifest.
export function loadedBatches(manifest: Manifest, files: { has(name: string): boolean }): string[] {
  return manifest.batches.map(({ file }) => file).filter((file) => files.has(file));
}

// The done batches of the map that count for this bundle. A map of another bundle counts for nothing.
function doneIn(manifest: Manifest, map: ImportMap | undefined): Set<string> {
  if (!map || map.bundleId !== manifest.bundleId) return new Set();
  return new Set(manifest.batches.filter((batch) => isBatchDone(map, batch)).map(({ file }) => file));
}

// The batch files that the map records as done, with the hash of the manifest entry.
export function doneBatches(manifest: Manifest, map: ImportMap | undefined): string[] {
  const done = doneIn(manifest, map);
  return manifest.batches.map(({ file }) => file).filter((file) => done.has(file));
}

// Each loaded batch that depends on a batch that is neither loaded nor done, with the missing batch files in the order
// of the manifest. A loaded batch that is done itself is not checked, because the import skips it.
export function earlierBatchProblems(manifest: Manifest, loaded: readonly string[], map: ImportMap | undefined): BundleProblem[] {
  const done = doneIn(manifest, map);
  const have = new Set([...loaded, ...done]);
  const order = manifest.batches.map(({ file }) => file);
  const problems: BundleProblem[] = [];
  for (const batch of manifest.batches) {
    if (!loaded.includes(batch.file) || done.has(batch.file)) continue;
    const missing = batch.dependsOn.filter((file) => !have.has(file)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (missing.length > 0) problems.push({ kind: "earlier-batch-missing", file: batch.file, missing: [...new Set(missing)] });
  }
  return problems;
}

// The entry of the scheme that an earlier run of the bundle created, also when no batch is done. The import then goes on
// in that scheme, and the person can have changed it after the run. So its content is never known without a read.
export function createdScheme(manifest: Manifest, map: ImportMap | undefined): ImportMapEntry | undefined {
  if (!map || map.bundleId !== manifest.bundleId) return undefined;
  const entry = entryOf(map, mappingKey("scheme", sourceSchemeId(manifest)));
  return entry?.how === "created" ? entry : undefined;
}

// The entry of the scheme of the bundle in the map, when an earlier run created it and a batch with a unit of the
// scheme is done. A unit of the scheme (an endorsement, a template, the question set, a rule) runs only after the
// scheme step succeeded, so such a done batch proves that the scheme is in place. A batch of lookups alone does not.
// Slice 10 Task 4: the entry of an existing target scheme (matched, with target "existing") counts with no done batch,
// because the person picked a scheme that is on the target. Any other matched scheme is still refused.
export function laterScheme(manifest: Manifest, map: ImportMap | undefined): ImportMapEntry | undefined {
  if (!map || map.bundleId !== manifest.bundleId) return undefined;
  const entry = entryOf(map, mappingKey("scheme", sourceSchemeId(manifest)));
  if (entry && isExistingTarget(entry)) return entry;
  if (!entry || entry.how !== "created") return undefined;
  const done = doneIn(manifest, map);
  const schemeUnit = manifest.units.some((unit) => unit.kind !== "lookup" && done.has(unit.batch));
  return schemeUnit ? entry : undefined;
}
