import type { QuestionPage, QuestionSet } from "../question-set/types";

// The triggers and validators that name a removed question. Spec: docs/specs/doing/slice-2-scheme-edit.md,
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
