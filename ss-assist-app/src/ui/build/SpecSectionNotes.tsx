import type { SectionState } from "../../domain/build/spec-build";
import { waitsFor } from "../../domain/build/spec-assemble";
import { planNeeds } from "../../domain/build/spec-schedule";
import type { SpecBuildState } from "./useSpecBuild";

// What the row of a section says about the other sections (slice 11 Task 39): the sections that it waits for, and what code
// changed because two sections picked the same system name.

const quoted = (titles: readonly string[]) => titles.map((title) => `"${title}"`).join(" and ");

export const SECTION_NOTE_TEXT = {
  after: (titles: readonly string[]) => `Assist builds this section after ${quoted(titles)}, because it needs the questions there.`,
  needsFailed: (titles: readonly string[]) => `Assist did not start this section, because it needs the questions of ${quoted(titles)}, and that part of the build failed. Go on with the build to try again, or give a reason not to build ${quoted(titles)}.`,
  renamed: (text: string, from: string, to: string) => `Two sections picked the system name ${from}. So the question "${text}" of this section has the system name ${to}.`,
  same: (text: string, name: string, title: string) => `The section "${title}" also asks "${text}". The build has this question one time, with the system name ${name}.`,
} as const;

// The sections of the build that are complete, and all of them, without the ones that the person left out.
export function completeOf({ build, leftOut }: Pick<SpecBuildState, "build" | "leftOut">): { done: number; of: number } {
  const sections = (build?.pages ?? []).flatMap((page) => page.sections).filter(({ sectionId, state }) => state === "built" || state === "not-built" || leftOut[sectionId] === undefined);
  return { done: sections.filter(({ state }) => state === "built" || state === "not-built").length, of: sections.length };
}

function textsOf({ build, plan, leftOut }: SpecBuildState, state: SectionState, titleOf: (sectionId: string) => string): string[] {
  if (state.state === "not-run" && build !== undefined && plan !== undefined && leftOut[state.sectionId] === undefined) {
    const waits = waitsFor(build, planNeeds(plan), leftOut, state.sectionId);
    const failed = waits.filter((need) => need.state === "failed");
    if (failed.length > 0) return [SECTION_NOTE_TEXT.needsFailed(failed.map(({ sectionId }) => titleOf(sectionId)))];
    return waits.length === 0 ? [] : [SECTION_NOTE_TEXT.after(waits.map(({ sectionId }) => titleOf(sectionId)))];
  }
  const joined = "joined" in state ? (state.joined ?? []) : [];
  return joined.map((one) => (one.kind === "renamed" ? SECTION_NOTE_TEXT.renamed(one.text, one.from, one.to) : SECTION_NOTE_TEXT.same(one.text, one.name, titleOf(one.sectionId))));
}

export function SectionNotes({ spec, state, titleOf }: { spec: SpecBuildState; state: SectionState; titleOf: (sectionId: string) => string }) {
  return textsOf(spec, state, titleOf).map((text) => (
    <p key={text} className="compare__note">
      {text}
    </p>
  ));
}
