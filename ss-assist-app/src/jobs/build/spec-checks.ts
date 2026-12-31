import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import type { JoinRecord } from "../../domain/build/spec-build";
import type { Checklist } from "../../domain/build/spec-checklist";
import { textNotChecked } from "../../domain/build/spec-checklist-text";
import { compareBuild, matchesOf, unlistedAnswers, type SectionComparison, type Unsure } from "../../domain/build/spec-compare";
import type { CorrectionChange } from "../../domain/build/spec-correct";
import type { CorrectionState } from "../../domain/build/spec-correct-loop";
import { partsNotChecked, type PartsNotChecked } from "../../domain/build/spec-not-checked";
import type { SpecSection } from "../../domain/build/spec-sections";
import { plainWords } from "../../domain/build/spec-texts";
import { notBuilt } from "../../domain/build/rules/not-built";
import type { SpecBuildState } from "./useSpecBuild";

// What Assist did not check, or is not sure of, in the compare of a build with its specification (slice 19 Task 16). The view of the compare
// (SpecCorrection.tsx) and the count of the open points use the same lists, so a list with an entry is never without a point.

const NO_PARTS: PartsNotChecked = { decide: [], compare: [], optional: [], policyCovers: [], besideTable: [], unclear: [], unclearGiven: [], kept: [], notUsed: [], notUsedClosed: [], notSaid: [], counts: { decide: 0, compare: 0 } };

// Why Assist did not check a section.
// - failed, not-run: the call that reads its text. refused, no-question: the call gave no question that Assist can use.
// - no-table: code can read no table in it. no-compare: the compare failed.
// - no-result: the section has no result. The list of the parts that are not covered has it too.
export type UncheckedWhy = { kind: "failed"; why: string } | { kind: "not-run" | "refused" | "no-question" | "no-table" | "no-compare" | "no-result" };

function uncheckedWhy(state: SectionComparison["state"] | undefined, model: Checklist["sections"][number]["model"]): UncheckedWhy | null {
  if (state === undefined) return { kind: "no-compare" };
  if (state === "not-in-plan") return null;
  if (state === "no-result") return { kind: "no-result" };
  if (model?.state === "failed") return { kind: "failed", why: model.why };
  if (model?.state === "not-run") return { kind: "not-run" };
  if (state === "compared") return null;
  return model === undefined ? { kind: "no-table" } : { kind: model.refused.length > 0 ? "refused" : "no-question" };
}

// The answers that a correction gave to a question.
function newAnswers(change: CorrectionChange): string[] {
  if (change.kind === "added") return change.after.options;
  return change.kind === "changed" ? change.after.options.filter((option) => !change.before.options.includes(option)) : [];
}

function factsOf({ moves, notMoved, stayed, build, checklist, changes }: CorrectionState) {
  const compared = compareBuild(checklist, build);
  const items = new Map(matchesOf(checklist, build).map(({ item, built }) => [built.name, item]));
  const unlisted = new Set(changes.filter((change) => unlistedAnswers(newAnswers(change), items.get(change.name)).length > 0));
  const tables = new Map<string, string>(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, question.text ?? ""] as const)));
  // The table of a question that has the text of the specification. Only its place is then not certain.
  const placeOnly = ({ why, item, built }: Unsure) => (why === "reworded" && item !== null && built.length === 1 && plainWords(item.text) === plainWords(built[0]!.text) ? (tables.get(built[0]!.name) ?? null) : null);
  const hasMoved = new Set(moves.map(({ name }) => name));
  // "Changed by Assist" has a line for a question that code moved.
  const isSaid = (one: Unsure) => placeOnly(one) !== null && hasMoved.has(one.built[0]!.name);
  const states = new Map(compared.map(({ sectionId, state }) => [sectionId, state]));
  const parts = () => {
    try {
      return partsNotChecked(checklist, build, { notMoved, stayed });
    } catch {
      // The list of the pages says that this check did not run (SpecBuild.tsx).
      return NO_PARTS;
    }
  };
  return {
    compared,
    states,
    unlisted,
    placeOnly,
    unsure: compared.map(({ sectionId, unsure }) => ({ sectionId, list: unsure.filter((one) => !isSaid(one)) })),
    parts: parts(),
    // The text of a compared section that Assist did not compare.
    textLeft: checklist.sections.filter(({ sectionId }) => states.get(sectionId) === "compared").flatMap((section) => textNotChecked(section).map((text) => ({ sectionId: section.sectionId, text }))),
    // The questions of the text that code did not take, although the specification can ask for them. The words of the other refused ones are not in
    // the text, or the text says that they are not needed.
    refused: checklist.sections.flatMap(({ sectionId, model }) => (states.get(sectionId) === "compared" && model?.state === "read" ? model.refused.filter(({ why }) => why === "change-unclear" || why === "long-quote").map(() => ({ sectionId })) : [])),
    // The questions whose place Assist did not change. The other ones are in the closed parts to compare.
    notMoved: notMoved.filter((one) => !one.isPolicyCover),
    stayed: stayed.filter((one) => !one.isPolicyCover && !one.isToCompare),
  };
}

type Facts = ReturnType<typeof factsOf>;
const known = new WeakMap<CorrectionState, Facts>();

// twice: the questions that two sections built. They have their own list.
export function specFacts(corrections: CorrectionState, twice: readonly TwiceGroup[] = []): Facts {
  // The view and the counts read the same state, so the compare runs one time for it.
  const facts = known.get(corrections) ?? factsOf(corrections);
  known.set(corrections, facts);
  const twiceNames = twice.map(({ questions }) => new Set(questions.flatMap(({ copies }) => copies.map(({ name }) => name))));
  const isTwice = ({ built }: Unsure) => built.length > 1 && twiceNames.some((names) => built.every(({ name }) => names.has(name)));
  return twice.length === 0 ? facts : { ...facts, unsure: facts.unsure.map(({ sectionId, list }) => ({ sectionId, list: list.filter((one) => !isTwice(one)) })) };
}

export type Unchecked = { sectionId: string; title: string; why: UncheckedWhy };

// noPage: how many sections are on no page. toCompare: those of them that no other list has and that no later step reads.
export function uncheckedSections({ checklist }: Pick<CorrectionState, "checklist">, { states }: Pick<Facts, "states">, sections: readonly SpecSection[]): { sections: Unchecked[]; noPage: number; toCompare: number } {
  const models = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model]));
  const out = sections.filter(({ id }) => states.get(id) === "not-in-plan");
  const { parts, noBuild }: ReturnType<typeof notBuilt> = out.length === 0 ? { parts: [], noBuild: [] } : notBuilt(sections);
  const ofRules = new Set(parts.flatMap(({ sectionIds }) => sectionIds));
  const left = out.filter(({ id }) => !ofRules.has(id));
  return {
    sections: sections.flatMap(({ id, title }) => {
      const why = uncheckedWhy(states.get(id), models.get(id));
      return why === null ? [] : [{ sectionId: id, title, why }];
    }),
    noPage: left.length,
    toCompare: left.filter(({ id }) => noBuild.includes(id)).length,
  };
}

// A record of the build that asks the person to look at a section. It is in the note of the section (SpecSectionNotes.tsx).
function isOpenRecord(one: JoinRecord, twiceNames: ReadonlySet<string>): boolean {
  switch (one.kind) {
    case "need-not-seen":
      return true;
    case "renamed":
      // Two sections ask the same words. When code gives the person a choice about them, that choice has the point.
      return one.alsoIn !== undefined && !twiceNames.has(one.to);
    case "not-seen":
      // The list of the parts that are not covered has it.
      return false;
  }
}

function openRecords({ build, buildsAgain, askedTwice: { groups } }: Pick<SpecBuildState, "build" | "buildsAgain" | "askedTwice">): { sectionId: string }[] {
  const twiceNames = new Set(groups.flatMap(({ questions }) => questions.flatMap(({ copies }) => copies.map(({ name }) => name))));
  // A second call that can still start has its own point, and the page then does not show the records.
  const again = new Set(buildsAgain.map(({ sectionId }) => sectionId));
  return (build?.pages ?? []).flatMap(({ sections }) => sections).flatMap((section) => ("joined" in section && !again.has(section.sectionId) ? (section.joined ?? []).filter((one) => isOpenRecord(one, twiceNames)).map(() => ({ sectionId: section.sectionId })) : []));
}

const countBySection = (points: readonly { sectionId: string }[]) => points.reduce((counts, { sectionId }) => counts.set(sectionId, (counts.get(sectionId) ?? 0) + 1), new Map<string, number>());

// The points of the lists above. total: each point one time, without the parts to decide and to compare (notCheckedCounts) and the faults.
// bySection also has the parts to compare, for the line of the page.
export type SpecChecks = { total: number; bySection: ReadonlyMap<string, number> };
export const NO_CHECKS: SpecChecks = { total: 0, bySection: new Map() };

// Before the compare starts, for example after a stop in the reading of the text, no section with a result is checked.
export function specChecks(spec: Pick<SpecBuildState, "build" | "buildsAgain" | "corrections" | "askedTwice" | "sections">): SpecChecks {
  const { build, corrections, askedTwice: { groups: twice }, sections } = spec;
  const records = openRecords(spec);
  if (corrections === undefined) {
    const built = (build?.pages ?? []).flatMap((page) => page.sections).filter(({ state }) => state === "built");
    const points = [...built, ...records];
    return { total: points.length, bySection: countBySection(points) };
  }
  const facts = specFacts(corrections, twice);
  const unchecked = uncheckedSections(corrections, facts, sections);
  const points = [
    ...records,
    ...unchecked.sections.filter(({ why }) => why.kind !== "no-result"),
    ...facts.textLeft,
    ...facts.refused,
    ...facts.unsure.flatMap(({ sectionId, list }) => list.map(() => ({ sectionId }))),
    ...facts.notMoved,
    ...facts.stayed,
    ...facts.unlisted,
  ];
  const { compare, besideTable, unclearGiven } = facts.parts;
  return { total: points.length + Number(unchecked.toCompare > 0), bySection: countBySection([...points, ...compare, ...besideTable, ...unclearGiven]) };
}
