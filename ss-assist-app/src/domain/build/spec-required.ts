import type { QuestionSet } from "../question-set/types";
import { conditionRecords, conditionsOf, type SpecBuild } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { expectedRequired, matchesOf, type KeptReason } from "./spec-compare";
import { withConditions } from "./spec-conditions";

// The change of a build that code makes from the checklist with no model call (slice 11 Task 33). Required or optional
// follows the specification with no exception (Nic, 2026-12-24). Core gives two exceptions (KeptReason in spec-compare.ts).

type Place = { sectionId: string; itemId: string; name: string; text: string };
// required is the new setting.
export type RequiredChange = Place & { required: boolean };
// A question that the specification marks as required or conditional, and that stays optional.
export type RequiredKept = Place & { reason: KeptReason };

function withFlags(set: QuestionSet, flags: ReadonlyMap<string, boolean>): QuestionSet {
  const questionPages = set.questionPages.map((page) => ({
    ...page,
    questions: page.questions.map((question) => ({
      ...question,
      required: flags.get(question.formName ?? "") ?? question.required,
      columns: question.columns.map((column) => ({ ...column, required: flags.get(`${question.formName ?? ""}_${column.formName ?? ""}`) ?? column.required })),
    })),
  }));
  return { ...set, questionPages };
}

// Set required for each question with a certain match. The result has each change for the view, and each question that a
// rule of Core keeps optional. It never changes the input, and a second run changes nothing.
//
// recordSection makes the conditions again after each section, and it then takes the required flag from the condition that
// the section asked for. So the wish of the specification also goes there. A later section can complete a condition, and
// the question is then required.
export function setRequired(build: SpecBuild, checklist: Checklist): { build: SpecBuild; changes: RequiredChange[]; kept: RequiredKept[] } {
  const records = conditionRecords(build);
  const flags = new Map<string, boolean>();
  const wishes = new Map<string, boolean>();
  const changes: RequiredChange[] = [];
  const kept: RequiredKept[] = [];
  for (const match of matchesOf(checklist, build)) {
    const { item, built } = match;
    const expected = expectedRequired(match, records);
    if (expected === null) continue;
    const place = { sectionId: item.sectionId, itemId: item.id, name: built.name, text: built.text };
    wishes.set(built.name, item.required !== "optional");
    flags.set(built.name, expected.value);
    if (expected.value !== built.field.required) changes.push({ ...place, required: expected.value });
    if (expected.kept !== null) kept.push({ ...place, reason: expected.kept });
  }
  const pages = build.pages.map((page) => ({
    ...page,
    sections: page.sections.map((section) =>
      "conditions" in section && section.conditions !== undefined ? { ...section, conditions: section.conditions.map((asked) => ({ ...asked, required: wishes.get(asked.target) ?? asked.required })) } : section,
    ),
  }));
  return { build: { set: withConditions(withFlags(build.set, flags), conditionsOf({ pages })), pages }, changes, kept };
}
