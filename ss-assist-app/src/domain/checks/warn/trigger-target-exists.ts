import type { QuestionSet } from "../../question-set/types";
import { pageLabel } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// When Core reads a set, it removes each trigger whose target it does not find, and gives no error
// (QuestionSetSerializerService.cs:133-140, :289-326). The match is case-sensitive (List<string>.Contains).
// - A question trigger matches a name of any page: a question form name, a bare column form name, or a
//   "<question>_<column>" name (SER:298-300). A generated composite name does not match.
// - A page trigger matches a page id (QuestionPageId) only (SER:297).
// Core does not read the rules of a trigger here, so this check does not read testQuestionName.
// Core adds a null name to the list, and C# interpolation writes null as "". This check does the same, so a null
// target matches as it does in Core. required-fields reports a null target.

// The names that a question trigger can target, in Core's order. SER:296-301.
function targetNames(set: QuestionSet): ReadonlySet<string | null> {
  const names = new Set<string | null>();
  for (const page of set.questionPages) {
    const questions = page.questions ?? [];
    for (const question of questions) names.add(question.formName);
    for (const question of questions) for (const column of question.columns ?? []) names.add(column.formName);
    for (const question of questions) {
      for (const column of question.columns ?? []) names.add(`${question.formName ?? ""}_${column.formName ?? ""}`);
    }
  }
  return names;
}

const EFFECT = "SchemeServe removes the trigger when it next loads the scheme, and shows no error.";

export const triggerTargetExists: Check = {
  id: "trigger-target-exists",
  level: "warn",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:133-140, :289-326",
  title: "Each trigger points to a question or a page that exists",
  run: ({ set }) => {
    const names = targetNames(set);
    const pageIds = new Set(set.questionPages.map((page) => page.questionPageId));
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questionTriggers ?? []).forEach((trigger, index) => {
        if (names.has(trigger.targetQuestion)) return;
        findings.push({
          target: `questionPages[${pageIndex}].questionTriggers[${index}].targetQuestion`,
          message:
            `Question trigger ${index + 1} on ${pageLabel(page, pageIndex)} points to "${trigger.targetQuestion ?? ""}", ` +
            `but no question or column has that form name. ${EFFECT}`,
        });
      });
    });
    (set.pageTriggers ?? []).forEach((trigger, index) => {
      if (pageIds.has(trigger.pageName)) return;
      findings.push({
        target: `pageTriggers[${index}].pageName`,
        message: `Page trigger ${index + 1} points to the page id "${trigger.pageName ?? ""}", but no page has that id. ${EFFECT}`,
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
