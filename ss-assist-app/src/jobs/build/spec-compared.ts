import type { SectionState } from "../../domain/build/spec-build";
import { isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import type { QuestionPage } from "../../domain/question-set/types";
import type { SpecChecks } from "./spec-checks";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// "I have compared this" (slice 19 Task 16, Nic, 2026-12-31): the person says that they compared a page with the specification, so a build that they
// checked can be green. The answer is about one page. It covers only the points that nothing but a compare can close. It never covers a problem
// that blocks the import, a part that the build does not have, a suggestion, a question that two sections built, or a point of the rules, the
// rates, or the documents.

// changed: the person compared it, and then its questions, its text, or its points changed. The points are then open again.
export type Compared = "no" | "yes" | "changed";
// count: the points that the answer covers. sign: what the person sees at that moment. The answer is good only for the same sign.
export type ToCompare = { key: string; count: number; sign: string; compared: Compared };

// The key of the points that no page of the plan has.
export const REST_KEY = "rest";

type Spec = Pick<SpecBuildState, "work" | "corrections" | "compared">;

// Before the end of the correction, nobody can know the points, so there is nothing to compare.
const canCompare = ({ work, corrections }: Spec) => corrections !== undefined && corrections.next === null && !isBuilding(work);

const answerOf = ({ compared }: Spec, key: string, count: number, sign: string): ToCompare => {
  const old = compared[key];
  return { key, count, sign, compared: count === 0 || old === undefined ? "no" : old === sign ? "yes" : "changed" };
};

// The faults that a compare closes, by section. A missing question is a part that is not covered, and a list with no options blocks the import.
function faultsToCompare({ corrections }: Spec): { id: string; sectionId: string }[] {
  return corrections === undefined ? [] : openFaults(corrections).filter((fault) => !isToDecide(fault) && !fault.id.startsWith("missing:") && !fault.id.startsWith("no-options:"));
}

type Page = { key: string; sections: readonly SectionState[]; page: QuestionPage | undefined };

export function pageToCompare(spec: Spec & Pick<SpecBuildState, "sections" | "decideSections">, { key, sections, page }: Page, checks: SpecChecks): ToCompare {
  const { corrections } = spec;
  if (!canCompare(spec) || corrections === undefined) return answerOf(spec, key, 0, "");
  const ids = new Set(sections.map(({ sectionId }) => sectionId));
  const isOwn = ({ sectionId }: { sectionId: string }) => ids.has(sectionId);
  const faults = faultsToCompare(spec).filter(isOwn);
  const count = faults.length + [...ids].reduce((sum, id) => sum + (checks.bySection.get(id) ?? 0) + (spec.decideSections.get(id) ?? 0), 0);
  if (count === 0) return answerOf(spec, key, 0, "");
  const { checklist, notMoved, stayed, changes } = corrections;
  const sign = JSON.stringify([count, page, sections, spec.sections.filter(({ id }) => ids.has(id)), faults, checklist.sections.filter(isOwn), notMoved.filter(isOwn), stayed.filter(isOwn), changes.filter(isOwn)]);
  return answerOf(spec, key, count, sign);
}

const openTwice = ({ askedTwice }: Pick<SpecBuildState, "askedTwice">) => askedTwice.groups.filter(({ state }) => state === "open").length;

// The points of the compare that no page of the plan has, such as a sentence about all questions. A change of any question opens them again.
export function restToCompare(spec: Spec & Pick<SpecBuildState, "build" | "sections" | "notCheckedCounts" | "askedTwice">, pages: readonly { toCompare?: ToCompare }[], checks: SpecChecks): ToCompare {
  const { corrections, build, notCheckedCounts: { decide, compare } } = spec;
  if (!canCompare(spec) || corrections === undefined) return answerOf(spec, REST_KEY, 0, "");
  const all = checks.total + compare + decide - openTwice(spec) + faultsToCompare(spec).length;
  const count = all - pages.reduce((sum, { toCompare }) => sum + (toCompare?.count ?? 0), 0);
  if (count <= 0) return answerOf(spec, REST_KEY, 0, "");
  const { checklist, notMoved, stayed } = corrections;
  return answerOf(spec, REST_KEY, count, JSON.stringify([count, build?.set, spec.sections, checklist, notMoved, stayed]));
}

// settled: the points that the person compared. left: the points that still wait for a compare.
export type ComparedCounts = { settled: number; left: number };

export function comparedCounts(items: readonly ToCompare[]): ComparedCounts {
  const sum = (list: readonly ToCompare[]) => list.reduce((all, { count }) => all + count, 0);
  return { settled: sum(items.filter(({ compared }) => compared === "yes")), left: sum(items.filter(({ compared }) => compared !== "yes")) };
}

// What the status still asks the person to check: all of it, or, when the person compared everything, only what a compare does not close.
export function stillToCheck(spec: Pick<SpecBuildState, "notCheckedCounts" | "askedTwice" | "corrections">, { settled, left }: ComparedCounts, faults: number): { decide: number; compare: number; faults: number } {
  if (settled === 0 || left > 0) return { ...spec.notCheckedCounts, faults };
  const missing = spec.corrections === undefined ? 0 : openFaults(spec.corrections).filter(({ id }) => id.startsWith("missing:")).length;
  return { decide: openTwice(spec), compare: 0, faults: Math.min(faults, missing) };
}
