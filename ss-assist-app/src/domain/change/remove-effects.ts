import type { QuestionPage, QuestionSet, Rule } from "../question-set/types";

// The triggers and validators that name a removed question. Spec: docs/specs/done/slice-2-scheme-edit.md,
// "The operations", remove-question. Source: ../SchemeServe.Core at 247c7db46. SER is
// SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
// - Core removes a question trigger whose target is the question, on the next read (SER:288-326). The match is exact.
// - Core removes a validator when one of its rules tests the question, on the next read (SER:328-368). Exact match.
// - A question trigger or a page trigger whose rule tests the question stays (SER:1270-1290). Core resolves a test
//   question without case (RuleEvaluationService.cs:141), so this match ignores case.
// The UI words each effect: plain-change.ts with Debug off, and scheme-edit-proposal.ts with page ids for Debug.

export type RemoveEffect =
  | { kind: "trigger-target" | "trigger-test" | "validator"; index: number; page: QuestionPage; pageIndex: number }
  | { kind: "page-trigger-test"; index: number };

export function removeEffects(set: QuestionSet, formName: string): RemoveEffect[] {
  const effects: RemoveEffect[] = [];
  const tests = (rules: readonly { testQuestionName: string | null }[] | undefined) =>
    (rules ?? []).some((rule) => typeof rule.testQuestionName === "string" && rule.testQuestionName.toLowerCase() === formName.toLowerCase());
  set.questionPages.forEach((page, pageIndex) => {
    (page.questionTriggers ?? []).forEach((trigger, index) => {
      if (trigger.targetQuestion === formName) effects.push({ kind: "trigger-target", index, page, pageIndex });
      else if (tests(trigger.rules)) effects.push({ kind: "trigger-test", index, page, pageIndex });
    });
    (page.validators ?? []).forEach((validator, index) => {
      if ((validator.rules ?? []).some((rule) => rule.testQuestionName === formName)) effects.push({ kind: "validator", index, page, pageIndex });
    });
  });
  (set.pageTriggers ?? []).forEach((trigger, index) => {
    if (tests(trigger.rules)) effects.push({ kind: "page-trigger-test", index });
  });
  return effects;
}

// The places inside a set that hold a system id. Spec: docs/specs/doing/slice-15-system-id-change.md, "References".
// - "trigger-target": the target of a question trigger. Core matches it with case (SER:289-319).
// - "trigger-test" and "page-trigger-test": the test question of a rule of a question trigger or a page trigger. Core
//   resolves it with no case (RuleEvaluationService.cs:141).
// - "validator-test": the test question of a rule of a validator. Core matches it with case, and also accepts the own
//   form name of a column on the same page (SER:329-368).
// - "percentage-of": the percentageOf of a question. It holds a system id. Core does not say how it matches it, so the
//   match is with case.
// - "field-value": the testValue of a rule whose testValueType is "Field". It holds a system id
//   (QuoteApi/DAL/ValidationData.cs:851-854). The quote reads it in place of the test question
//   (RuleEvaluationService.cs:93), so the match is the same as a trigger test, with no case. The testParameter of a
//   rule is a lookup id, so the walk does not visit it.
// - "cover-source-column": the coverSourceColumnName of a charge or a modifier of a question. It holds the own form
//   name of a column of the same question. The quote matches it with no case (QuoteApi/BLL/CaseRecordCreationService.cs:1828-1831).
export type SetReferencePlace =
  | "trigger-target"
  | "trigger-test"
  | "page-trigger-test"
  | "validator-test"
  | "field-value"
  | "percentage-of"
  | "cover-source-column";

// One reference. pageIndex is null for a page trigger. questionIndex is set only for percentage-of and
// cover-source-column. ignoreCase is true when Core matches the name with no case.
export type SetReference = { place: SetReferencePlace; name: string; pageIndex: number | null; questionIndex: number | null; ignoreCase: boolean };

const IGNORES_CASE: ReadonlySet<SetReferencePlace> = new Set(["trigger-test", "page-trigger-test", "field-value", "cover-source-column"]);

// Call rename for each reference inside the set, and write the name that it returns. A field with no name is skipped.
// It changes the set in place.
export function mapSetReferences(set: QuestionSet, rename: (reference: SetReference) => string): void {
  const visit = (place: SetReferencePlace, name: string | null | undefined, pageIndex: number | null, questionIndex: number | null): string | null | undefined => {
    if (typeof name !== "string" || name === "") return name;
    return rename({ place, name, pageIndex, questionIndex, ignoreCase: IGNORES_CASE.has(place) });
  };
  const rules = (list: readonly Rule[], place: SetReferencePlace, pageIndex: number | null) => {
    for (const rule of list) {
      rule.testQuestionName = visit(place, rule.testQuestionName, pageIndex, null) ?? null;
      if (rule.testValueType === "Field") rule.testValue = visit("field-value", rule.testValue, pageIndex, null) ?? null;
    }
  };
  set.questionPages.forEach((page, pageIndex) => {
    for (const trigger of page.questionTriggers ?? []) {
      trigger.targetQuestion = visit("trigger-target", trigger.targetQuestion, pageIndex, null) ?? null;
      rules(trigger.rules ?? [], "trigger-test", pageIndex);
    }
    for (const validator of page.validators ?? []) rules(validator.rules ?? [], "validator-test", pageIndex);
    page.questions.forEach((question, questionIndex) => {
      if (typeof question.percentageOf === "string") question.percentageOf = visit("percentage-of", question.percentageOf, pageIndex, questionIndex);
      for (const item of [...(question.charges ?? []), ...(question.modifiers ?? [])]) {
        if (typeof item.coverSourceColumnName === "string") {
          item.coverSourceColumnName = visit("cover-source-column", item.coverSourceColumnName, pageIndex, questionIndex);
        }
      }
    });
  });
  for (const trigger of set.pageTriggers ?? []) rules(trigger.rules ?? [], "page-trigger-test", null);
}

