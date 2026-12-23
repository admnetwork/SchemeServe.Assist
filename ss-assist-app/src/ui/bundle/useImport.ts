import { useCallback, useEffect, useRef, useState } from "react";
import { checkBundle, type BundleCheck } from "../../domain/bundle/check";
import type { ImportMap } from "../../domain/bundle/import-map";
import { doneBatches, earlierBatchProblems, loadedBatches } from "../../domain/bundle/later-batch";
import { manifestFormat, readBundleFiles, type BundleRead, type LoadedFile, type LoadRefusal } from "../../domain/bundle/read";
import type { BundleProblem } from "../../domain/bundle/types";

// The import of a bundle, slice 7 Task 6: load the files and check the whole bundle against its manifest.
// The bytes stay in React state only, for the mapping review of Task 7. Nothing here sends a file to the Worker or to
// SchemeServe, or writes it to browser storage.
// Task 12: the person can load manifest.json with only the batch files to run now. checkBundle then checks each loaded
// file, and a split lookup must load whole. A loaded batch that depends on a batch that is neither loaded nor recorded
// done in the import map is a problem, which names each missing batch file. The import map comes from the caller.

export type ImportChecked = {
  status: "checked";
  // The JSON files of the bundle by name. One copy of the bytes of each file.
  files: Map<string, Uint8Array>;
  // The problems of checkBundle and, when it found none, each missing earlier batch (Task 12).
  check: BundleCheck;
  // The problems of checkBundle alone, so that a new import map can check the earlier batches again. Absent means the
  // problems of `check`.
  bundleProblems?: BundleProblem[];
  // Review R1: the batch files of the manifest that are neither loaded nor done in the import map. Absent means none.
  notLoaded?: string[];
  // The format that manifest.json states, to name an unknown version.
  format: { name: unknown; version: unknown } | undefined;
  readAt: string;
};

export type ImportState = { status: "empty" } | { status: "checking" } | { status: "refused"; refusal: LoadRefusal } | ImportChecked;

// The import map of a bundle on the target, or undefined when there is none.
export type MapOf = (bundleId: string) => ImportMap | undefined;

// The problems of the check with each missing earlier batch, when checkBundle found no problem.
function withEarlier(check: BundleCheck, files: Map<string, Uint8Array>, map: ImportMap | undefined): BundleProblem[] {
  const { manifest, problems } = check;
  if (!manifest || problems.length > 0) return problems;
  return earlierBatchProblems(manifest, loadedBatches(manifest, files), map);
}

// The batch files of the manifest that are neither loaded nor done in the import map.
function notLoadedOf(check: BundleCheck, files: Map<string, Uint8Array>, map: ImportMap | undefined): string[] {
  const { manifest } = check;
  if (!manifest) return [];
  const have = new Set([...loadedBatches(manifest, files), ...doneBatches(manifest, map)]);
  return manifest.batches.map(({ file }) => file).filter((file) => !have.has(file));
}

export function useImport() {
  const [state, setState] = useState<ImportState>({ status: "empty" });
  // A later load makes the result of an earlier load stale.
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  // Check the files that `reader` gives. It gives the new state, or undefined when a later load replaced this one.
  const take = useCallback(async (reader: () => Promise<BundleRead>, mapOf?: MapOf): Promise<ImportState | undefined> => {
    generation.current += 1;
    const own = generation.current;
    // The bytes of an earlier bundle go before the next load reads its files.
    setState({ status: "checking" });
    const read = await reader();
    if (own !== generation.current) return undefined;
    let next: ImportState;
    if (!read.ok) next = { status: "refused", refusal: read.refusal };
    else {
      const check = await checkBundle(read.files, { subset: true });
      if (own !== generation.current) return undefined;
      const map = check.manifest ? mapOf?.(check.manifest.bundleId) : undefined;
      next = {
        status: "checked",
        files: read.files,
        check: { ...check, problems: withEarlier(check, read.files, map) },
        bundleProblems: check.problems,
        notLoaded: notLoadedOf(check, read.files, map),
        format: manifestFormat(read.files),
        readAt: new Date().toISOString(),
      };
    }
    setState(next);
    return next;
  }, []);

  const load = useCallback((list: readonly LoadedFile[], mapOf?: MapOf) => take(() => readBundleFiles(list), mapOf), [take]);

  // Slice 11 Task 15: a built bundle in memory. It gets each check that a loaded bundle gets. It holds every batch, so no
  // earlier batch can be missing, and the check needs no import map.
  const loadBuilt = useCallback((files: Map<string, Uint8Array>) => take(async () => ({ ok: true, files })), [take]);

  // Drop the loaded bundle and any load in progress, so that the bytes do not stay in memory.
  const clear = useCallback(() => {
    generation.current += 1;
    setState((current) => (current.status === "empty" ? current : { status: "empty" }));
  }, []);

  // Check the earlier batches of the loaded bundle again with an import map that the person loaded (Task 12).
  const applyMap = useCallback((map: ImportMap) => {
    setState((current) => {
      if (current.status !== "checked" || current.check.manifest?.bundleId !== map.bundleId) return current;
      const base = { ...current.check, problems: current.bundleProblems ?? current.check.problems };
      return { ...current, check: { ...current.check, problems: withEarlier(base, current.files, map) }, notLoaded: notLoadedOf(base, current.files, map) };
    });
  }, []);

  return { state, load, loadBuilt, clear, applyMap };
}

export type Importer = ReturnType<typeof useImport>;
