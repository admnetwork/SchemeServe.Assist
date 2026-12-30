import type { CutItem, SourceId, Unmoved } from "./types";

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
// - a page with a charge or a modifier of Main.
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
    if (name === undefined || !choices.has(name)) return true;
    return [...list(question.charges), ...list(question.modifiers)].some((item) => item.riskGroup === MAIN_RISK_GROUP);
  });
}

// The reasons for a trigger or a validator that lost its target.
export const LOST_TEXT = {
  lostPageTrigger: "The page trigger shows or hides a page that the cut leaves out. Assist removed the trigger from the set.",
  lostQuestionTrigger:
    "The question trigger shows or hides a question that the cut leaves out. Assist removed the trigger from its page.",
  lostValidator: "The validator tests a question that its page does not hold. Assist removed the validator from its page.",
} as const;

// Remove each trigger and validator whose target the set does not hold, and give each one as unmoved.
// The rules are those of Core's read, which removes the same items with no notice
// (QSA/BLL/QuestionSetSerializerService.cs:140, :279, :289-368):
// - a page trigger whose pageName is not a page of the set,
// - a question trigger whose targetQuestion is not a question, a column, or "<question>_<column>" of the set,
// - a validator with a rule whose testQuestionName is not a question or a column of its own page.
// The bundle does not keep a lost item in the body: Core's read of the source shows no such item, and a save with a
// target that does not exist is not proven safe. `unmoved` lists each one, so the cut never drops one silently.
// A page with no page id is left as it is, because the export lists that whole page as unmoved.
export function dropLostLinks(set: Json): { set: Json; lost: Unmoved[] } {
  const schemeId: SourceId = isPositiveInteger(set.schemeId) ? set.schemeId : 0;
  const pages = Array.isArray(set.questionPages) ? set.questionPages : [];
  // Only a page that goes in the bundle can be a target: a page with its own page id, and not a later page with the
  // id of an earlier page. questionSetRecords leaves the others out and lists them as unmoved.
  const pageNames = new Set<string>();
  const questionNames = new Set<string>();
  for (const page of pages) {
    if (!isObject(page) || typeof page.questionPageId !== "string" || page.questionPageId === "") continue;
    if (pageNames.has(page.questionPageId)) continue;
    pageNames.add(page.questionPageId);
    for (const name of ownNames(page, true)) questionNames.add(name);
  }

  const lost: Unmoved[] = [];
  const keptPages = pages.map((page) => {
    if (!isObject(page) || typeof page.questionPageId !== "string" || page.questionPageId === "") return page;
    const sourceId = page.questionPageId;
    const own = new Set(ownNames(page, false));
    const copy: Json = { ...page };
    if (Array.isArray(page.questionTriggers)) {
      copy.questionTriggers = page.questionTriggers.filter((trigger) => {
        const target = isObject(trigger) ? trigger.targetQuestion : undefined;
        if (typeof target === "string" && questionNames.has(target)) return true;
        lost.push({ kind: "page", sourceId, item: "question-trigger", ...(typeof target === "string" ? { name: target } : {}), reason: LOST_TEXT.lostQuestionTrigger });
        return false;
      });
    }
    if (Array.isArray(page.validators)) {
      copy.validators = page.validators.filter((validator) => {
        const missing = (isObject(validator) ? list(validator.rules) : []).find(
          (rule) => typeof rule.testQuestionName !== "string" || !own.has(rule.testQuestionName),
        );
        if (missing === undefined) return true;
        const name = missing.testQuestionName;
        lost.push({ kind: "page", sourceId, item: "validator", ...(typeof name === "string" ? { name } : {}), reason: LOST_TEXT.lostValidator });
        return false;
      });
    }
    return copy;
  });

  const copy: Json = { ...set, questionPages: keptPages };
  if (Array.isArray(set.pageTriggers)) {
    copy.pageTriggers = set.pageTriggers.filter((trigger) => {
      const target = isObject(trigger) ? trigger.pageName : undefined;
      if (typeof target === "string" && pageNames.has(target)) return true;
      lost.push({ kind: "question-set", sourceId: schemeId, item: "page-trigger", ...(typeof target === "string" ? { name: target } : {}), reason: LOST_TEXT.lostPageTrigger });
      return false;
    });
  }
  return { set: copy, lost };
}

// The names that a trigger or a validator can target on the page: each question and column form name. With
// `joined`, also "<question>_<column>", as Core's trigger check has (QuestionSetSerializerService.cs:297-301).
function ownNames(page: Json, joined: boolean): string[] {
  const names: string[] = [];
  for (const question of list(page.questions)) {
    const formName = nameOf(question.formName);
    if (formName !== undefined) names.push(formName);
    for (const column of list(question.columns)) {
      const columnName = nameOf(column.formName);
      if (columnName === undefined) continue;
      names.push(columnName);
      if (joined && formName !== undefined) names.push(`${formName}_${columnName}`);
    }
  }
  return names;
}

export type QuestionSetCut =
  | { ok: true; set: Json; cut: CutItem[]; leftOut: CutItem[]; lost: Unmoved[] }
  | { ok: false; reason: "unknown-risk-group" };

// The set with only Main, the chosen risk groups, their pages, and every main page. No choice means no cut.
// The copy keeps every other field and the order of the set. A name that is not a choice refuses the cut.
// Then dropLostLinks removes each trigger and validator that lost its target, and gives it in `lost`.
export function cutQuestionSet(set: Json, chosen: readonly string[]): QuestionSetCut {
  const choices = riskGroupChoices(set);
  const choiceNames = new Set(choices.map(({ name }) => name));
  if (chosen.some((name) => !choiceNames.has(name))) return { ok: false, reason: "unknown-risk-group" };
  if (chosen.length === 0) return { ok: true, ...dropLostLinks(set), cut: [], leftOut: [] };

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
    ...dropLostLinks({ ...set, questionPages: keptPages, riskGroups: keptGroups }),
    cut: choices.filter(({ name }) => keep.has(name)),
    leftOut: choices.filter(({ name }) => !keep.has(name)),
  };
}

// The left-out risk groups by source id, for a reference that a slot makes.
export function leftOutById(leftOut: readonly CutItem[]): Map<SourceId, string> {
  return new Map(leftOut.filter(({ sourceId }) => sourceId !== 0).map(({ sourceId, name }) => [sourceId, name]));
}

// The cut of the ratings. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 3. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Export", step 6.
// - leftOutRiskGroups: the ids of the risk groups that the cut leaves out. Empty means no cut by risk group.
// - mainKept: true when the cut keeps Main. The main ratings (risk group 0) go only then.
// - insurers: the ids of the chosen insurers. Empty means every insurer.
export type RatingCut = { leftOutRiskGroups: ReadonlySet<SourceId>; mainKept: boolean; insurers: ReadonlySet<SourceId> };

// True when the cut keeps the rating. As for a rule, a rating under any insurer (0) goes with every cut by insurer.
// A rating of a risk group that the cut does not leave out goes, also when the set has no risk group of that id, as a
// page of a risk group that is not in the set goes. The insurer and the risk group come from the read of the rating.
export function ratingInCut(rating: { insurerId: SourceId; riskGroupId: SourceId }, cut: RatingCut): boolean {
  if (cut.insurers.size > 0 && rating.insurerId !== 0 && !cut.insurers.has(rating.insurerId)) return false;
  if (rating.riskGroupId === 0) return cut.mainKept;
  return !cut.leftOutRiskGroups.has(rating.riskGroupId);
}
