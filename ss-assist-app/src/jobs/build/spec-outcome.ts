import type { SectionState } from "../../domain/build/spec-build";
import { emptyListsOf } from "../../domain/build/spec-compare";
import { isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import { isOpenSection } from "../../domain/build/spec-result";
import { openPartsOf, faultsOf, type NotCoveredSection } from "./spec-not-covered";
import type { ComparedCounts } from "./spec-compared";
import type { RuleCheck } from "./spec-open-facts";
import type { PageView } from "./spec-page-list";
import { countsOf, openSuggestions, sectionMarks, sectionsOf } from "./spec-progress";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// The state of a specification build (slice 19 Task 16). The box of the status, the title, and the strip read buildState, and the lines of the
// pages read pageState. Both use the same open points, so they never disagree. A view gives the words and the colours.

// reasons: what blocks the import. notCovered: the parts of the specification that the build does not have, or not in full.
// openPoints: all that waits for the person, with the reasons and the parts that are not covered.
// ruleCheck: why the rules are not all compared with the whole specification. Absent when they are, and before the reading of the rules.
// compared: the points that the person compared with the specification, and those that still wait for it. openPoints does not have the first ones.
export type SpecOutcome = { canGo: boolean; reasons: number; notCovered: number; openPoints: number; ruleCheck?: RuleCheck; compared?: ComparedCounts };

// looking: the build ended, and Assist looks for missing questions. not-complete: a run stopped, or a section has no result.
// open: nothing blocks the import, and a part is missing, a point waits for the person, or a check of the rules is not complete. complete: code knows of no open point.
export type BuildState = "not-started" | "no-usable-plan" | "plan-ready" | "working" | "looking" | "not-complete" | "blocked" | "open" | "complete";

// The worst state of the build. outcome is absent before the build, and until the panel has it.
export function buildState(spec: SpecBuildState, outcome: SpecOutcome | undefined): BuildState {
  const { work, build, plan, planProblems, canGoOn } = spec;
  if (isBuilding(work)) return "working";
  if (work !== undefined) return "looking";
  if (build === undefined) return plan !== undefined ? "plan-ready" : planProblems.length > 0 ? "no-usable-plan" : "not-started";
  const { failed, notRun } = countsOf(spec);
  if (canGoOn || failed + notRun > 0) return "not-complete";
  if (outcome === undefined) return "open";
  return outcome.reasons > 0 ? "blocked" : outcome.openPoints > 0 || outcome.notCovered > 0 || outcome.ruleCheck !== undefined ? "open" : "complete";
}

export type Tone = "working" | "waiting" | "stop" | "open" | "done";

export function toneOf(state: BuildState, outcome: SpecOutcome | undefined): Tone {
  switch (state) {
    case "working":
    case "looking":
      return "working";
    case "not-started":
    case "plan-ready":
      return "waiting";
    case "no-usable-plan":
    case "blocked":
      return "stop";
    case "not-complete":
      return outcome?.reasons === 0 ? "open" : "stop";
    case "open":
      return "open";
    case "complete":
      return "done";
  }
}

// The sections that wait for a second call when no build runs. A section with no result is counted for that.
const againLater = (spec: SpecBuildState, sections: readonly SectionState[]): number => {
  const again = new Set(isBuilding(spec.work) ? [] : spec.buildsAgain.map(({ sectionId }) => sectionId));
  return sections.filter((section) => again.has(section.sectionId) && !isOpenSection(section)).length;
};

// The worst state of a page of the plan. points: its open points, without the page itself. toCheck: what Assist did not check or is not sure
// of. The page is then not green, but it does not open for that only, because each section of a long specification can have such a point.
// empty: each section ended, and the page has no question, so the new scheme has nothing of it.
export function pageState(spec: SpecBuildState, sections: readonly SectionState[], { points: found, toCheck, questions }: { points: number; toCheck: number; questions: number }): Pick<PageView, "state" | "count" | "points" | "needsPerson"> {
  const { leftOut, work } = spec;
  const mustSee = found + againLater(spec, sections);
  const points = mustSee + toCheck;
  const running = new Set(sectionMarks(spec).running);
  const open = sections.filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined && !running.has(section.sectionId));
  const failed = open.filter(({ state }) => state === "failed").length;
  const notRun = open.length - failed;
  const inWork = sections.filter(({ sectionId }) => running.has(sectionId)).length;
  if (failed > 0) return { state: "failed", count: failed, points, needsPerson: true };
  if (notRun > 0 && !isBuilding(work)) return { state: "not-started", count: notRun, points, needsPerson: true };
  if (inWork > 0) return { state: "running", count: 0, points, needsPerson: false };
  if (notRun > 0) return { state: "waiting", count: 0, points, needsPerson: false };
  if (mustSee > 0) return { state: "open", count: points, points, needsPerson: true };
  const out = sections.filter(({ sectionId, state }) => state !== "built" && leftOut[sectionId] !== undefined).length;
  if (out > 0) return { state: "left-out", count: out, points, needsPerson: false };
  if (questions === 0) return { state: "empty", count: 1, points: points + 1, needsPerson: true };
  return toCheck > 0 ? { state: "open", count: points, points, needsPerson: false } : { state: "built", count: 0, points, needsPerson: false };
}

const hasNoOptions = ({ id }: { id: string }) => id.startsWith("no-options:");

// The faults that the person can compare. A list with no options blocks the import, so it is not one of them.
export const faultsToCheck = ({ corrections }: Pick<SpecBuildState, "corrections">): number => (corrections === undefined ? 0 : openFaults(corrections).filter((fault) => !hasNoOptions(fault) && !isToDecide(fault)).length);

// The reasons that the total counts in another place, or that are not for the person.
// - One reason names all the failed sections, and one names all that did not run. The list of the parts that are not covered has each section.
// - One reason names all the lists with no options. After the correction, each of them is a fault.
// - "The build is in progress" asks nothing of the person.
function countedReasons(spec: SpecBuildState): number {
  const { build, corrections, leftOut, work } = spec;
  const open = sectionsOf(spec).filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined);
  const isFault = !isBuilding(work) && build !== undefined && corrections !== undefined && openFaults(corrections).some(hasNoOptions) && emptyListsOf(build).length > 0;
  return new Set(open.map(({ state }) => state)).size + Number(isFault) + Number(isBuilding(work));
}

// What each part of the page shows as open. unread: the pages of the PDF that Assist could not read. notRead: the parts of the text that it did
// not read for the missing questions. base: the parts that the reference scheme does not have. ruleCheck: 1 when the check of the rules against the
// whole specification needs another try.
export type OpenFacts = Record<"unread" | "notRead" | "base" | "plan" | "suggestions" | "rules" | "ruleCheck" | "rates" | "documents", number>;

// checks: what Assist did not check, or is not sure of (specChecks in spec-checks.ts). settled: the points that the person compared.
export type Points = { reasons: number; missing: readonly NotCoveredSection[]; pages: readonly PageView[]; checks: number; facts: OpenFacts; settled?: number };

// All that waits for the person. Each point of the line of a page is in it one time.
export function openPointsOf(spec: SpecBuildState, { reasons, missing, pages, checks, facts, settled = 0 }: Points): number {
  const sum = (counts: readonly number[]) => counts.reduce((all, count) => all + count, 0);
  return (
    Math.max(0, reasons - countedReasons(spec)) +
    sum(missing.map(openPartsOf)) +
    sum([...faultsOf(spec).other.values()]) +
    spec.notCheckedCounts.decide +
    spec.notCheckedCounts.compare +
    againLater(spec, sectionsOf(spec)) +
    checks -
    settled +
    pages.filter(({ state }) => state === "empty").length +
    Number(spec.conditionsNotChecked) +
    Number(spec.partsNotChecked) +
    openSuggestions(spec) +
    sum(Object.values(facts))
  );
}
