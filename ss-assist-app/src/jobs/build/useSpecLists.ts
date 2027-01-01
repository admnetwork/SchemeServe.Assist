import { useMemo } from "react";
import type { HandOverBuild } from "../../domain/build/hand-over";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import { isBuilding, type SpecSource, type SpecBuildState } from "./useSpecBuild";
import { NO_CHECKS, specChecks } from "./spec-checks";
import { restToCompare, settledOf } from "./spec-compared";
import { notCovered } from "./spec-not-covered";
import { pageList, totalsOf } from "./spec-page-list";

// The lists that a view of a specification build shows: the pages, their size, and what the build does not cover (slice 19 Task 16). Code
// compares the build with the specification again for them, so they change only with the build, and not with each letter that the person types.
type Options = { spec: SpecBuildState; source: SpecSource; set: HandOverBuild["set"] | undefined; conditions: readonly ConditionRecord[] | undefined; rated?: ReadonlySet<string> };

const NO_CONDITIONS: readonly ConditionRecord[] = [];

export function useSpecLists({ spec, source, set, conditions = NO_CONDITIONS, rated }: Options) {
  const { build, plan, work, leftOut, corrections, leftOutConditions, leftOutAsks, buildsAgain, decideSections, sections, askedTwice, compared } = spec;
  return useMemo(() => {
    const missing = notCovered(spec, sections, conditions, rated);
    // The correction still changes these lists while the build runs.
    const checks = isBuilding(work) ? NO_CHECKS : specChecks(spec);
    const pages = set === undefined ? [] : pageList({ spec, set, missing: missing.sections, conditions, checks });
    const rest = restToCompare(spec, pages, checks);
    return {
      missing,
      checks,
      // The pages of the PDF that Assist could not read are not in the build either.
      count: missing.sections.length + source.read.unread.length,
      pages,
      // The points of the compare that no page has.
      rest,
      settled: settledOf([...pages.flatMap(({ toCompare }) => toCompare ?? []), rest]),
      totals: set === undefined ? undefined : totalsOf(set, conditions),
    };
    // spec is a new object at each render. These are the fields that the lists read.
  }, [build, plan, work, leftOut, corrections, leftOutConditions, leftOutAsks, buildsAgain, decideSections, sections, askedTwice, compared, conditions, rated, set, source]);
}
