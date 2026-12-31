import { useMemo } from "react";
import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import { compareBuild, matchesOf, unlistedAnswers, type Unsure } from "../../domain/build/spec-compare";
import { faultId, type CorrectionChange } from "../../domain/build/spec-correct";
import { isToDecide, openFaults, type CorrectionState } from "../../domain/build/spec-correct-loop";
import { partsNotChecked, type PartsNotChecked } from "../../domain/build/spec-not-checked";
import { plainWords } from "../../domain/build/spec-texts";

// What stays to check after the correction of a build (slice 11 Task 33): the faults, and the parts that code cannot check. A view gives the
// words.

const NO_PARTS: PartsNotChecked = { decide: [], compare: [], optional: [], policyCovers: [], besideTable: [], unclear: [], unclearGiven: [], kept: [], notUsed: [], notUsedClosed: [], notSaid: [], counts: { decide: 0, compare: 0 } };

// The answers that a correction gave to a question.
function newAnswers(change: CorrectionChange): string[] {
  if (change.kind === "added") return change.after.options;
  return change.kind === "changed" ? change.after.options.filter((option) => !change.before.options.includes(option)) : [];
}

// twice: the questions that two sections built. They have their own list.
export function useSpecFaults(corrections: CorrectionState, twice: readonly TwiceGroup[] = []) {
  const { moves, notMoved, stayed, build, checklist } = corrections;
  // open has the faults that are not a decision of the person.
  const faults = useMemo(() => openFaults(corrections), [corrections]);
  const open = faults.filter((fault) => !isToDecide(fault));
  const compared = useMemo(() => compareBuild(checklist, build), [checklist, build]);
  const texts = useMemo(
    () => new Map(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => [[question.formName ?? "", question.text ?? ""] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.text ?? ""] as const)])),
    [build],
  );
  const items = useMemo(() => new Map(matchesOf(checklist, build).map(({ item, built }) => [built.name, item])), [checklist, build]);
  const hasUnlisted = (change: CorrectionState["changes"][number]) => unlistedAnswers(newAnswers(change), items.get(change.name)).length > 0;
  const models = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model]));
  const tables = new Map<string, string>(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, question.text ?? ""] as const)));
  // The table of a question that has the text of the specification. Only its place is then not certain.
  const placeOnly = ({ why, item, built }: Unsure) => (why === "reworded" && item !== null && built.length === 1 && plainWords(item.text) === plainWords(built[0]!.text) ? (tables.get(built[0]!.name) ?? null) : null);
  const hasMoved = new Set(moves.map(({ name }) => name));
  // "Changed by Assist" has a line for a question that code moved.
  const isSaid = (one: Unsure) => placeOnly(one) !== null && hasMoved.has(one.built[0]!.name);
  const twiceNames = twice.map(({ questions }) => new Set(questions.flatMap(({ copies }) => copies.map(({ name }) => name))));
  const isTwice = ({ built }: Unsure) => built.length > 1 && twiceNames.some((names) => built.every(({ name }) => names.has(name)));
  // The matches that code is not sure of, by section.
  const unsure = compared.map(({ sectionId, unsure: list }) => ({ sectionId, list: list.filter((item) => !isSaid(item) && !isTwice(item)) }));
  const parts = useMemo(() => {
    try {
      return partsNotChecked(checklist, build, { notMoved, stayed });
    } catch {
      // The list of the pages says that this check did not run (SpecBuild.tsx).
      return NO_PARTS;
    }
  }, [checklist, build, notMoved, stayed]);
  // The lists with no options, by the id of their fault.
  const emptyLists = new Map(compared.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "no-options" ? [[faultId(fault), fault] as const] : []))));
  const states = new Map(compared.map(({ sectionId, state }) => [sectionId, state]));
  return { faults, open, texts, hasUnlisted, models, placeOnly, unsure, parts, emptyLists, states };
}
