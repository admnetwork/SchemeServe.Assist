import { draftBuild, startRun, withOutcome, type SpecDraft } from "./spec-assemble";
import { conditionRecords, findSection, type SectionOutcome, type SectionState, type SpecBuild } from "./spec-build";
import { isOpenSection, itemsOf } from "./spec-result";

// A new call for a built section with parts that Assist did not use (slice 11 Task 35).
//
// The questions of the section can be in the conditions and the tables of other sections, and a correction can have changed them. So code never
// takes them out of the build. It keeps the reply of each section, and it puts the whole build together again with the new reply in place of
// the old one. So there is no second copy. The correction then starts again. The new build is used only when it is better.

export type SkippedParts = { sectionId: string; count: number };

const sectionsOf = ({ pages }: SpecBuild) => pages.flatMap(({ sections }) => sections);

// The built sections with parts of a reply that are not in the build.
export const skippedParts = (build: SpecBuild): SkippedParts[] =>
  sectionsOf(build).flatMap((state) => (state.state === "built" && (state.skipped?.length ?? 0) > 0 ? [{ sectionId: state.sectionId, count: state.skipped!.length }] : []));

// The replies of all runs so far. A run after a correction starts with the corrected build, so its draft has only its own replies. A failed
// call takes no reply away.
export function keepReplies(old: SpecDraft | undefined, run: SpecDraft): SpecDraft {
  if (old === undefined) return startRun(run, []);
  const add = (draft: SpecDraft, outcomes: ReadonlyMap<string, SectionOutcome>, again: boolean) => [...outcomes].reduce((next, [id, outcome]) => ("failure" in outcome ? next : withOutcome(next, id, outcome, again)), draft);
  return startRun(add(add(old, run.outcomes, false), run.again, true), []);
}

const withReplies = (draft: SpecDraft, outcomes: readonly (readonly [string, SectionOutcome])[]) => outcomes.reduce<SpecDraft>((next, [id, outcome]) => withOutcome(next, id, outcome), { ...draft, outcomes: new Map(), serial: draft.start });

// What the new call sees, for sectionCall. With usable needs it is a second call: it sees the sections that the plan and the first reply name, and it can name
// no other one. When the sections run one after the other, it sees the sections before it.
export function rerunPlace(replies: SpecDraft, sectionId: string): { draft: SpecDraft; again: boolean } {
  if (replies.needs !== null) return { draft: replies, again: true };
  const all = [...replies.outcomes];
  return { draft: withReplies(replies, all.slice(0, all.findIndex(([id]) => id === sectionId))), again: false };
}

const openIn = (build: SpecBuild) => sectionsOf(build).filter(isOpenSection).length;
const skippedIn = (build: SpecBuild) => skippedParts(build).reduce((sum, { count }) => sum + count, 0);
const itemsIn = (state: SectionState) => itemsOf(state).filter(({ kind }) => kind !== "page").length;
const notBuiltIn = (build: SpecBuild) => conditionRecords(build).filter(({ state }) => state === "not-built").length;

// The replies and the build with the new reply, or null when the old result must stay: the call failed, or the whole build is not better. Better means
// that it has fewer parts that are not used. No section may then fail or have fewer questions, columns, or options, and no condition may be lost.
export function replaceReply(replies: SpecDraft, sectionId: string, outcome: SectionOutcome, current: SpecBuild): { replies: SpecDraft; build: SpecBuild } | null {
  if ("failure" in outcome) return null;
  const next = replies.needs === null ? withReplies(replies, [...replies.outcomes].map(([id, old]) => [id, id === sectionId ? outcome : old] as const)) : withOutcome(replies, sectionId, outcome, true);
  const build = draftBuild(next);
  const old = draftBuild(replies);
  const isBetter = findSection(build, sectionId).state.state === "built" && openIn(build) <= openIn(current) && skippedIn(build) < skippedIn(current) && sectionsOf(old).every((state) => itemsIn(findSection(build, state.sectionId).state) >= itemsIn(state)) && notBuiltIn(build) <= notBuiltIn(old);
  return isBetter ? { replies: next, build } : null;
}
