import { useEffect, useRef } from "react";
import { importComplete } from "../../domain/bundle/import-choices";
import type { ImportMap } from "../../domain/bundle/import-map";
import type { ImportRunState } from "./useImportRun";

// Slice 2a Task 13: a run that completes the import calls forget, which removes the kept choices of the import. Each
// run counts once, so that a later map of a bundle keeps its choices while the result of an earlier run is on show.
export function useImportEnd(state: ImportRunState, map: ImportMap | undefined, forget: () => void): void {
  const handled = useRef<unknown>(undefined);
  useEffect(() => {
    if (state.status !== "finished" || handled.current === state.run) return;
    handled.current = state.run;
    if (importComplete(state.run, map)) forget();
  }, [state, map, forget]);
}
