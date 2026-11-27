import type { CutItem, SourceId } from "./types";

// The cut of a question set by risk group. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// Spec, "Cuts and batches": only the chosen risk groups, plus all main pages.
// Source: ../SchemeServe.Core at e4dafc793. QSA is SchemeServe.QuestionSetsApi.
//
// How a page belongs to a risk group. A page has no risk-group field (QSA/Models/QuestionSets/QuestionPage.cs:8-43).
// A question names its risk group by name (Question.cs:178), and so do its charges and modifiers (Question.cs:209-210,
// TableCharge.cs:21, TableDiscount.cs:24). So a page belongs to each risk group that a question, charge, or modifier on it names.
//
// What a main page is. Core adds the risk group "Main" to every save (RiskGroup.cs:28,
// QSA/BLL/QuestionSetSerializerService.cs:1319-1402), so Main always goes and the person does not choose it.
// A main page is a page that a cut must always hold:
// - the calculation page and the underwriting page, which Core names by page id (QuestionPage.cs:42-43),
// - a page with no questions,
// - a page with a question of no risk group, of Main, or of a name that is not a risk group of the set.
// A page whose every question names a risk group other than Main goes only with one of its risk groups.
// A page goes whole. A main page can hold a question of a left-out risk group. That question stays, and the bundle
// lists the left-out risk group in `references` as not held.

export const MAIN_RISK_GROUP = "Main";
const ALWAYS_PAGES: ReadonlySet<string> = new Set(["PageCalculation", "PageUnderwriting"]);

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function nameOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

// The risk groups of the set that a person can choose: every risk group apart from Main, in the order of the set.
// The source id is the risk-group id, or 0 when the read gave no id. The name is the key, as in Core.
export function riskGroupChoices(set: unknown): CutItem[] {
  if (!isObject(set)) return [];
  const seen = new Set<string>();
  const choices: CutItem[] = [];
  for (const group of list(set.riskGroups)) {
    const name = nameOf(group.name);
    if (name === undefined || name === MAIN_RISK_GROUP || seen.has(name)) continue;
    seen.add(name);
    choices.push({ sourceId: isPositiveInteger(group.id) ? group.id : 0, name });
  }
  return choices;
}

// Each risk-group name that a question, charge, or modifier of the page names, in order, once each.
export function riskGroupNamesOf(page: unknown): string[] {
  const names = new Set<string>();
  for (const question of isObject(page) ? list(page.questions) : []) {
    for (const item of [question, ...list(question.charges), ...list(question.modifiers)]) {
      const name = nameOf(item.riskGroup);
      if (name !== undefined) names.add(name);
    }
  }
  return [...names];
}

// True when a cut must always hold the page. `choices` holds the names of the risk groups that a person can choose.
export function isMainPage(page: unknown, choices: ReadonlySet<string>): boolean {
  if (!isObject(page)) return true;
  if (typeof page.questionPageId === "string" && ALWAYS_PAGES.has(page.questionPageId)) return true;
  const questions = list(page.questions);
  if (questions.length === 0) return true;
  return questions.some((question) => {
    const name = nameOf(question.riskGroup);
    return name === undefined || !choices.has(name);
  });
}

export type QuestionSetCut =
  | { ok: true; set: Json; cut: CutItem[]; leftOut: CutItem[] }
  | { ok: false; reason: "unknown-risk-group" };

// The set with only Main, the chosen risk groups, their pages, and every main page. No choice means no cut.
// The copy keeps every other field and the order of the set. A name that is not a choice refuses the cut.
export function cutQuestionSet(set: Json, chosen: readonly string[]): QuestionSetCut {
  const choices = riskGroupChoices(set);
  const choiceNames = new Set(choices.map(({ name }) => name));
  if (chosen.some((name) => !choiceNames.has(name))) return { ok: false, reason: "unknown-risk-group" };
  if (chosen.length === 0) return { ok: true, set, cut: [], leftOut: [] };

  const keep = new Set(chosen);
  const pages = Array.isArray(set.questionPages) ? set.questionPages : [];
  const keptPages = pages.filter((page) => isMainPage(page, choiceNames) || riskGroupNamesOf(page).some((name) => keep.has(name)));
  const groups = Array.isArray(set.riskGroups) ? set.riskGroups : [];
  const keptGroups = groups.filter((group) => {
    const name = isObject(group) ? nameOf(group.name) : undefined;
    return name === undefined || !choiceNames.has(name) || keep.has(name);
  });
  return {
    ok: true,
    set: { ...set, questionPages: keptPages, riskGroups: keptGroups },
    cut: choices.filter(({ name }) => keep.has(name)),
    leftOut: choices.filter(({ name }) => !keep.has(name)),
  };
}

// The left-out risk groups by source id, for a reference that a slot makes.
export function leftOutById(leftOut: readonly CutItem[]): Map<SourceId, string> {
  return new Map(leftOut.filter(({ sourceId }) => sourceId !== 0).map(({ sourceId, name }) => [sourceId, name]));
}
