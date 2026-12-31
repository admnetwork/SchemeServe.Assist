import { useMemo } from "react";
import type { HandOverBuild } from "../../domain/build/hand-over";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import type { SpecSource, SpecBuildState } from "./useSpecBuild";
import { faultsOf, notCovered } from "./spec-not-covered";
import { pageList, totalsOf } from "./spec-page-list";

// The lists that a view of a specification build shows: the pages, their size, and what the build does not cover (slice 19 Task 16). Code
// compares the build with the specification again for them, so they change only with the build, and not with each letter that the person types.
type Options = { spec: SpecBuildState; source: SpecSource; set: HandOverBuild["set"] | undefined; conditions: readonly ConditionRecord[] | undefined };

const NO_CONDITIONS: readonly ConditionRecord[] = [];

export function useSpecLists({ spec, source, set, conditions = NO_CONDITIONS }: Options) {
  const { build, plan, work, leftOut, corrections, leftOutConditions, leftOutAsks, buildsAgain, decideSections, sections } = spec;
  return useMemo(() => {
    const missing = notCovered(spec, sections, conditions);
    return {
      missing,
      // The pages of the PDF that Assist could not read are not in the build either.
      count: missing.sections.length + source.read.unread.length,
      blocking: missing.sections.filter(({ blocks }) => blocks).length,
      missingFaults: [...faultsOf(spec).missing.values()].reduce((sum, count) => sum + count, 0),
      pages: set === undefined ? [] : pageList({ spec, set, missing: missing.sections, conditions }),
      totals: set === undefined ? undefined : totalsOf(set, conditions),
    };
    // spec is a new object at each render. These are the fields that the lists read.
  }, [build, plan, work, leftOut, corrections, leftOutConditions, leftOutAsks, buildsAgain, decideSections, sections, conditions, set, source]);
}
