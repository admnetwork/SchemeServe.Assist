import type { ComparisonType, Rule } from "../../question-set/types";
import { pageLabel, SAVE_FAILS } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// The save writes the test type of each question trigger, validator, and page trigger rule as its Display name
// (QuestionSetSerializerService.cs:1285, :1307, :1432). The read has no case for NOT_CONTAINS, EMAIL, or DATATYPE,
// and throws "Unhandled Test Type" (SER:455-536). The save reads the set again after it writes the file, so the save
// gives a 500 error, and each later read of the saved set fails until someone repairs the file.
// The read skips the rules of a trigger whose target is missing (TemplateParser.cs:200, :485-488, :562). So for
// such a trigger the save can pass. This check still fails on it, on purpose: the safe answer is to block the save.

const UNREAD_TYPES: ReadonlySet<ComparisonType> = new Set<ComparisonType>(["NOT_CONTAINS", "EMAIL", "DATATYPE"]);

// The save gives a 500 error after it writes the file, and each later read fails. The message says this in plain words.
const EFFECT =
  `SchemeServe saves this test type but cannot read it. ${SAVE_FAILS} ` +
  "SchemeServe writes the scheme before the error, so each later load of the saved scheme also fails.";

export const ruleTestType: Check = {
  id: "rule-test-type",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:455-536, :1285, :1307, :1432",
  title: "Each trigger and validator rule has a test type that SchemeServe can read",
  run: ({ set }) => {
    const findings: Finding[] = [];
    // Add a finding for each rule of the list with a test type that Core cannot read.
    const scan = (rules: Rule[] | null | undefined, path: string, owner: string) => {
      (rules ?? []).forEach((rule, index) => {
        if (!UNREAD_TYPES.has(rule.testType)) return;
        findings.push({
          target: `${path}.rules[${index}].testType`,
          message: `Rule ${index + 1} of ${owner} has the test type ${rule.testType}. ${EFFECT}`,
        });
      });
    };
    (set.questionPages ?? []).forEach((page, pageIndex) => {
      const pageOwner = pageLabel(page, pageIndex);
      (page.questionTriggers ?? []).forEach((trigger, index) => {
        scan(trigger.rules, `questionPages[${pageIndex}].questionTriggers[${index}]`, `question trigger ${index + 1} on ${pageOwner}`);
      });
      (page.validators ?? []).forEach((validator, index) => {
        scan(validator.rules, `questionPages[${pageIndex}].validators[${index}]`, `validator ${index + 1} on ${pageOwner}`);
      });
    });
    (set.pageTriggers ?? []).forEach((trigger, index) => {
      scan(trigger.rules, `pageTriggers[${index}]`, `page trigger ${index + 1}`);
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
