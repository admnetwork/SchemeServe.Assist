import { useCallback, useEffect, useRef, useState } from "react";
import { checkBundle, type BundleCheck } from "../../domain/bundle/check";
import { manifestFormat, readBundleFiles, type LoadedFile, type LoadRefusal } from "../../domain/bundle/read";

// The import of a bundle, slice 7 Task 6: load the files and check the whole bundle against its manifest.
// The bytes stay in React state only, for the mapping review of Task 7. Nothing here sends a file to the Worker or to
// SchemeServe, or writes it to browser storage.

export type ImportChecked = {
  status: "checked";
  // The JSON files of the bundle by name. One copy of the bytes of each file.
  files: Map<string, Uint8Array>;
  check: BundleCheck;
  // The format that manifest.json states, to name an unknown version.
  format: { name: unknown; version: unknown } | undefined;
  readAt: string;
};

export type ImportState = { status: "empty" } | { status: "checking" } | { status: "refused"; refusal: LoadRefusal } | ImportChecked;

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

  // Load the files and check them. It gives the new state, or undefined when a later load replaced this one.
  const load = useCallback(async (list: readonly LoadedFile[]): Promise<ImportState | undefined> => {
    generation.current += 1;
    const own = generation.current;
    // The bytes of an earlier bundle go before the next load reads its files.
    setState({ status: "checking" });
    const read = await readBundleFiles(list);
    if (own !== generation.current) return undefined;
    let next: ImportState;
    if (!read.ok) next = { status: "refused", refusal: read.refusal };
    else {
      const check = await checkBundle(read.files);
      if (own !== generation.current) return undefined;
      next = { status: "checked", files: read.files, check, format: manifestFormat(read.files), readAt: new Date().toISOString() };
    }
    setState(next);
    return next;
  }, []);

  // Drop the loaded bundle and any load in progress, so that the bytes do not stay in memory.
  const clear = useCallback(() => {
    generation.current += 1;
    setState((current) => (current.status === "empty" ? current : { status: "empty" }));
  }, []);

  return { state, load, clear };
}

export type Importer = ReturnType<typeof useImport>;
