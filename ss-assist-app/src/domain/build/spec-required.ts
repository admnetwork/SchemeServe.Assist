import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { conditionRecords, conditionsOf, type SpecBuild } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { KEPT_TEXT, TICK_TEXT, boxFieldsOf, expectedRequired, matchesOf, movedToEmptyTable, type KeptReason } from "./spec-compare";
import { withConditions } from "./spec-conditions";

// The change of a build that code makes from the checklist with no model call (slice 11 Task 33). Required or optional
// follows the specification with no exception (Nic, 2026-12-24). The rules of Core give the exceptions (KeptReason in
// spec-compare.ts).

// itemId is null for a question with no certain match.
type Place = { sectionId: string; itemId: string | null; name: string; text: string };
// required is the new setting. note says what SchemeServe does with it, when a person can not expect that.
export type RequiredChange = Place & { required: boolean; note?: string };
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

// Set required for each question with a certain match, and for each tick box of a question with more than one answer. The result has each change for the view, and each question that a
// rule of Core keeps optional. It never changes the input, and a second run changes nothing.
//
// recordSection makes the conditions again after each section, and it then takes the required flag from the condition that
// the section asked for. So the setting also goes there. While a condition is not built, that flag stays as the reply gave
// it. When a later section completes the condition, the next run sets the question and records the change.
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
    if (expected.kept !== "no-condition") wishes.set(built.name, expected.value);
    flags.set(built.name, expected.value);
    if (expected.value !== built.field.required) changes.push({ ...place, required: expected.value, ...(expected.value && parseControlType(built.field.controlType) === "CheckBox" ? { note: TICK_TEXT } : {}) });
    if (expected.kept !== null) kept.push({ ...place, reason: expected.kept });
  }
  // A person can choose only some of the answers, so each tick box of a question with more than one answer is optional.
  for (const { item, built } of boxFieldsOf(checklist, build)) {
    wishes.set(built.name, false);
    flags.set(built.name, false);
    if (built.field.required) changes.push({ sectionId: item.sectionId, itemId: item.id, name: built.name, text: built.text, required: false });
  }
  // Code put these questions in the table, so they must not refuse a quote with no item, whatever their match is.
  for (const { sectionId, built } of movedToEmptyTable(checklist, build)) {
    if (flags.has(built.name)) continue;
    wishes.set(built.name, false);
    flags.set(built.name, false);
    const place = { sectionId, itemId: null, name: built.name, text: built.text };
    if (built.field.required) changes.push({ ...place, required: false, note: KEPT_TEXT["table-can-be-empty"] });
    kept.push({ ...place, reason: "table-can-be-empty" });
  }
  const pages = build.pages.map((page) => ({
    ...page,
    sections: page.sections.map((section) =>
      "conditions" in section && section.conditions !== undefined ? { ...section, conditions: section.conditions.map((asked) => ({ ...asked, required: wishes.get(asked.target) ?? asked.required })) } : section,
    ),
  }));
  return { build: { set: withConditions(withFlags(build.set, flags), conditionsOf({ pages })), pages }, changes, kept };
}
