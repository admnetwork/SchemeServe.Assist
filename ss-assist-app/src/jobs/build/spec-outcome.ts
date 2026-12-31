import { isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import { isOpenSection } from "../../domain/build/spec-result";
import { openSuggestions, sectionsOf } from "./spec-progress";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// What the build is now, for the title, the strip, and the colour of the status (BU8 and BU9 of slice 19).

// notCovered: the parts of the specification that the build does not have, or not in full.
export type SpecOutcome = { canGo: boolean; reasons: number; notCovered: number };

// The faults that the person can compare. A list with no options blocks the import, so it is not one of them.
export const faultsToCheck = ({ corrections }: Pick<SpecBuildState, "corrections">): number => (corrections === undefined ? 0 : openFaults(corrections).filter((fault) => !fault.id.startsWith("no-options:") && !isToDecide(fault)).length);

// The reasons of the sections. One reason names all the failed sections, and one names all that did not run. The list of the parts that are
// not covered has each of these sections, so the reasons do not count again. While the build runs, a section that waits is no open point.
function sectionReasons(spec: SpecBuildState): number {
  const open = sectionsOf(spec).filter((section) => isOpenSection(section) && spec.leftOut[section.sectionId] === undefined);
  return new Set(open.map(({ state }) => state)).size;
}

// missingFaults: the faults that the list of the parts that are not covered counts already.
export function openPointsOf(spec: SpecBuildState, { reasons, notCovered }: SpecOutcome, more: { missingFaults: number; documents: number }): number {
  const faults = isBuilding(spec.work) ? 0 : Math.max(0, faultsToCheck(spec) - more.missingFaults);
  return Math.max(0, reasons - sectionReasons(spec)) + notCovered + faults + spec.notCheckedCounts.decide + openSuggestions(spec) + more.documents;
}
