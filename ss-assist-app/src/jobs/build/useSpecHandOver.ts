import { useMemo } from "react";
import { failReasons } from "../../domain/build/acturis-result";
import { handOver, notInBase, type HandOverBuild } from "../../domain/build/hand-over";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { specReview, type SpecResult } from "../../domain/build/spec-result";
import { specRuleNotes } from "../../domain/build/spec-rule-notes";
import { lostOf } from "./spec-progress";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// What a specification build gives before its hand over (slice 11 Tasks 15 and 22): the reasons that block the import, the faults of the
// reference scheme, and the points to check.

// handedOver: the build as it goes to the bundle, with the rules, the rating, and the documents.
// reading: Assist reads a reference scheme now.
type Options = { spec: SpecBuildState; handedOver: (SpecResult["build"] & HandOverBuild) | undefined; reading: boolean; name: string; reference: LoadedReference | undefined };

export function useSpecHandOver({ spec, handedOver, reading, name, reference }: Options) {
  const { build, work, result, base } = spec;
  const building = isBuilding(work);
  const state = useMemo(
    () => (result === undefined || handedOver === undefined ? undefined : handOver({ result: { ...result, build: handedOver }, stopped: false, running: building, reading, schemeName: name, reference, fileKind: "specification", lost: lostOf(build) })),
    [result, handedOver, build, building, reading, name, reference],
  );
  const baseFails = useMemo(() => (reference === undefined ? [] : failReasons(base).reasons), [reference, base]);
  const missing = useMemo(() => (reference === undefined ? [] : notInBase(reference)), [reference]);
  // The set with the accepted suggestions.
  const set = result?.build.set;
  const review = useMemo(() => (build === undefined ? undefined : specReview(set === undefined ? build : { ...build, set }, base)), [build, set, base]);
  const notes = useMemo(() => (build === undefined ? [] : specRuleNotes(build)), [build]);
  return { state, baseFails, missing, review, notes };
}
