import type { QuestionPage } from "../../question-set/types";
import { pageLabel } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// When Core reads a set, it removes each validator that has a rule whose test question it does not find, and gives
// no error (QuestionSetSerializerService.cs:278-279, :329-368). Core reads each page on its own, so a rule matches
// the names of its own page only: each question form name and each bare column form name that is not null or empty
// (SER:333-348). A "<question>_<column>" name does not match. The match is case-sensitive (string.Equals).
// A null or empty test question name never matches. A validator with no rules stays.
// The check gives one finding for each rule that does not match. Core removes the whole validator.

// The names that a rule of a validator on the page can test. SER:333-348.
function pageNames(page: QuestionPage): ReadonlySet<string> {
  const names = new Set<string>();
  for (const question of page.questions ?? []) {
    if (question.formName) names.add(question.formName);
    for (const column of question.columns ?? []) {
      if (column.formName) names.add(column.formName);
    }
  }
  return names;
}

export const validatorTargetExists: Check = {
  id: "validator-target-exists",
  level: "warn",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:278-279, :329-368",
  title: "Each validator rule tests a question on its own page",
  run: ({ set }) => {
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      const names = pageNames(page);
      (page.validators ?? []).forEach((validator, validatorIndex) => {
        (validator.rules ?? []).forEach((rule, ruleIndex) => {
          if (typeof rule.testQuestionName === "string" && names.has(rule.testQuestionName)) return;
          findings.push({
            target: `questionPages[${pageIndex}].validators[${validatorIndex}].rules[${ruleIndex}].testQuestionName`,
            message:
              `Rule ${ruleIndex + 1} of validator ${validatorIndex + 1} on ${pageLabel(page, pageIndex)} tests "${rule.testQuestionName ?? ""}", ` +
              "but that page has no question or column with that form name. " +
              "SchemeServe removes the validator when it next loads the scheme, and shows no error.",
          });
        });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
