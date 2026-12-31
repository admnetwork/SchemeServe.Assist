import { waitsFor } from "../../domain/build/spec-assemble";
import type { SectionState } from "../../domain/build/spec-build";
import { skippedParts } from "../../domain/build/spec-rerun";
import { isOpenSection, itemsOf } from "../../domain/build/spec-result";
import { planNeeds } from "../../domain/build/spec-schedule";
import { acceptedOf, progressOf } from "../../domain/build/spec-suggest";
import type { SpecBuildState } from "./useSpecBuild";

// How far a specification build is, in counts (slice 11 Tasks 22 and 39). A view gives the words.

// notBuilt counts the sections of the plan that gave no question or that the person left out. noPage counts the sections that the
// plan put on no page.
// lost has the parts of a reply that are not in the build, and the count of their sections.
export type Counts = { lost: { count: number; sections: number }; built: number; notBuilt: number; failed: number; notRun: number; noPage: number };

export function sectionsOf({ build }: SpecBuildState): SectionState[] {
  return build === undefined ? [] : build.pages.flatMap((page) => page.sections);
}

export function lostOf(build: SpecBuildState["build"]): Counts["lost"] {
  const parts = build === undefined ? [] : skippedParts(build);
  return { count: parts.reduce((sum, { count }) => sum + count, 0), sections: parts.length };
}

export function countsOf(spec: SpecBuildState): Counts {
  const { build, plan, leftOut } = spec;
  if (build === undefined || plan === undefined) return { lost: lostOf(build), built: 0, notBuilt: 0, failed: 0, notRun: 0, noPage: 0 };
  const count = (state: SectionState["state"]) => sectionsOf(spec).filter((section) => section.state === state && (!isOpenSection(section) || leftOut[section.sectionId] === undefined)).length;
  const [built, failed, notRun] = [count("built"), count("failed"), count("not-run")];
  return { lost: lostOf(build), built, failed, notRun, notBuilt: sectionsOf(spec).length - built - failed - notRun, noPage: plan.notUsed.length };
}

// The questions and the tables that the specification gave to a page.
export function countOnPage(spec: SpecBuildState, pageId: string | null): number {
  return sectionsOf(spec).flatMap(itemsOf).filter((item) => (item.kind === "question" || item.kind === "table") && item.pageId === pageId && !spec.askedTwice.names.has(item.formName)).length;
}

// The suggested questions that the person did not accept.
export const openSuggestions = ({ suggest }: SpecBuildState) => (suggest?.suggestions.length ?? 0) - acceptedOf(suggest).length;

// What a list of the sections needs beside their states, by section id. given has the names of the questions with options of the person.
export function sectionMarks(spec: SpecBuildState) {
  const { work } = spec;
  // Also a section that can still build something in this run.
  const builtIds = new Set((spec.build?.pages ?? []).flatMap((page) => page.sections).flatMap(({ sectionId, state }) => (state === "built" || (state === "not-run" && spec.leftOut[sectionId] === undefined) ? [sectionId] : [])));
  const given = new Set(spec.corrections?.given.map(({ name }) => name));
  const running = work?.step === "section" ? [work.sectionId] : work?.step === "sections" ? [...work.running, ...spec.buildsAgain.map(({ sectionId }) => sectionId)] : [];
  // The questions that Assist changed after the sections. "Changed by Assist" lists each of them (SpecCorrection.tsx).
  const changed = new Set([...(spec.corrections?.texts ?? []), ...(spec.corrections?.moves ?? []), ...(spec.corrections?.required ?? []), ...(spec.corrections?.changes ?? [])].map(({ sectionId }) => sectionId));
  return { builtIds, given, running, changed };
}

// The sections of the build that are complete, and all of them, without the ones that the person left out. A
// section that Assist builds again is not complete.
export function completeOf({ build, leftOut, buildsAgain, work }: Pick<SpecBuildState, "build" | "leftOut" | "buildsAgain" | "work">): { done: number; of: number } {
  const sections = (build?.pages ?? []).flatMap((page) => page.sections).filter(({ sectionId, state }) => state === "built" || state === "not-built" || leftOut[sectionId] === undefined);
  const again = new Set([...buildsAgain.map(({ sectionId }) => sectionId), ...(work?.step === "sections" ? [...work.running, ...work.waiting] : [])]);
  return { done: sections.filter(({ sectionId, state }) => (state === "built" || state === "not-built") && !again.has(sectionId)).length, of: sections.length };
}

// The sections that must build before "Run again" of this section can make a call. With none, it can.
export function blocksAgain({ build, plan, leftOut, work, buildsAgain }: SpecBuildState, { sectionId, state }: SectionState): string[] {
  if (work !== undefined || build === undefined || plan === undefined || leftOut[sectionId] !== undefined || (state !== "failed" && state !== "not-built")) return [];
  // "Run again" also makes each second call that waits.
  const again = new Set(buildsAgain.map((one) => one.sectionId));
  return waitsFor(build, planNeeds(plan), leftOut, sectionId).map((need) => need.sectionId).filter((id) => !again.has(id));
}

// The progress of the step that runs now, for the bar (BU6 of slice 19). It counts finished calls or sections, so it is never an estimate
// of the time. Null for a step of one call, and before Assist knows the count.
export function stepProgress(spec: SpecBuildState): { done: number; of: number } | null {
  const { work, suggest } = spec;
  if (work === undefined || work.step === "plan" || work.step === "divide") return null;
  const progress = work.step === "list" || work.step === "read" ? work.reading : work.step === "correct" ? { done: work.n - 1, of: work.of } : work.step === "suggest" ? (suggest === undefined ? { done: 0, of: 0 } : progressOf(suggest)) : completeOf(spec);
  return progress.of === 0 ? null : { done: progress.done, of: progress.of };
}

// The state of each section of the plan for the rows of the progress. part: the section is built, and a part of it is not.
export type SectionProgress = { sectionId: string; state: "done" | "part" | "out" | "running" | "waiting" | "failed" };

export function sectionProgress(spec: SpecBuildState): SectionProgress[] {
  const running = new Set(sectionMarks(spec).running);
  return sectionsOf(spec).map((section) => {
    const { sectionId, state } = section;
    if (running.has(sectionId)) return { sectionId, state: "running" };
    if (isOpenSection(section) && spec.leftOut[sectionId] !== undefined) return { sectionId, state: "out" };
    if (state === "built") return { sectionId, state: section.notBuilt !== null || (section.skipped?.length ?? 0) > 0 ? "part" : "done" };
    return { sectionId, state: state === "not-built" ? "out" : state === "failed" ? "failed" : "waiting" };
  });
}
