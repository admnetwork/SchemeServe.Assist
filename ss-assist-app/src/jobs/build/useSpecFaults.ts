import { useMemo } from "react";
import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import { faultId, type CorrectionChange } from "../../domain/build/spec-correct";
import { isToDecide, openFaults, type CorrectionState } from "../../domain/build/spec-correct-loop";
import type { SpecSection } from "../../domain/build/spec-sections";
import { specFacts, uncheckedSections } from "./spec-checks";

// What stays to check after the correction of a build (slice 11 Task 33): the faults, and the parts that code cannot check. A view gives the
// words.

export function useSpecFaults(corrections: CorrectionState, sections: readonly SpecSection[], twice: readonly TwiceGroup[] = []) {
  const { build, checklist } = corrections;
  // open has the faults that are not a decision of the person.
  const faults = useMemo(() => openFaults(corrections), [corrections]);
  const open = faults.filter((fault) => !isToDecide(fault));
  const texts = useMemo(
    () => new Map(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => [[question.formName ?? "", question.text ?? ""] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.text ?? ""] as const)])),
    [build],
  );
  const facts = useMemo(() => specFacts(corrections, twice), [corrections, twice]);
  const unchecked = useMemo(() => uncheckedSections(corrections, facts, sections), [corrections, facts, sections]);
  const models = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model]));
  // The lists with no options, by the id of their fault.
  const emptyLists = new Map(facts.compared.flatMap(({ faults: found }) => found.flatMap((fault) => (fault.kind === "no-options" ? [[faultId(fault), fault] as const] : []))));
  return { ...facts, faults, open, texts, hasUnlisted: (change: CorrectionChange) => facts.unlisted.has(change), models, emptyLists, unchecked };
}
