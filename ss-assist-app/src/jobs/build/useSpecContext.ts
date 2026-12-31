import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { SpecContext } from "./spec-context";
import { sectionProgress } from "./spec-progress";
import { isBuilding, type SpecBuildState, type SpecSource } from "./useSpecBuild";

// Gives the specification to part 1 Context (BU3 of slice 19). It changes with the results, and not with each letter that the person types.
// sourceKey is the number of the loaded source, so a new source starts with no open text. onContext is absent where no Context is.
type Options = { spec: SpecBuildState; source: SpecSource | undefined; sourceKey: number | undefined; reference: LoadedReference | undefined; onContext: ((context: SpecContext | undefined) => void) | undefined };

export function useSpecContext({ spec, source, sourceKey, reference, onContext }: Options): { onOpenText: ((sectionId: string) => void) | undefined } {
  const [open, setOpen] = useState<{ key: number; sectionId: string; count: number }>();
  const readAt = useMemo(() => new Date().toISOString(), [sourceKey]);
  const onOpen = useCallback((sectionId: string | undefined) => setOpen((last) => (sectionId === undefined || sourceKey === undefined ? undefined : { key: sourceKey, sectionId, count: (last?.count ?? 0) + 1 })), [sourceKey]);
  const { build, work, leftOut, buildsAgain, sections } = spec;
  const context = useMemo(
    (): SpecContext | undefined =>
      source && { source, readAt, sections, states: new Map(sectionProgress(spec).map((one) => [one.sectionId, one.state])), isBuilding: isBuilding(work), reference, open: open?.key === sourceKey ? open : undefined, onOpen },
    // spec is a new object at each render. These are the fields that the states read.
    [source, readAt, build, work, leftOut, buildsAgain, sections, reference, open, onOpen, sourceKey],
  );
  useLayoutEffect(() => onContext?.(context), [context, onContext]);
  return { onOpenText: onContext === undefined ? undefined : onOpen };
}
