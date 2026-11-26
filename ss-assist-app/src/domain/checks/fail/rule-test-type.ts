import type { ComparisonType, Rule } from "../../question-set/types";
import { failed, passed, type Check, type Finding } from "../types";

// The save writes the test type of each question trigger, validator, and page trigger rule as its Display name
// (QuestionSetSerializerService.cs:1285, :1307, :1432). The read has no case for NOT_CONTAINS, EMAIL, or DATATYPE,
// and throws "Unhandled Test Type" (SER:455-536). The save reads the set again after it writes the file, so the save
// gives a 500 error, and each later read of the saved set fails until someone repairs the file.
// The read skips the rules of a trigger whose target is missing (TemplateParser.cs:200, :485-488, :562). So for
// such a trigger the save can pass. This check still fails on it, on purpose: the safe answer is to block the save.

const UNREAD_TYPES: ReadonlySet<ComparisonType> = new Set<ComparisonType>(["NOT_CONTAINS", "EMAIL", "DATATYPE"]);

const EFFECT =
  "Core writes this test type at save but has no read for it. The save gives a 500 error after it writes the set, and each later read of the saved set fails.";

export const ruleTestType: Check = {
  id: "rule-test-type",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:455-536, :1285, :1307, :1432",
  title: "Each trigger and validator rule has a test type that Core can read",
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
      (page.questionTriggers ?? []).forEach((trigger, index) => {
        scan(trigger.rules, `questionPages[${pageIndex}].questionTriggers[${index}]`, `question trigger ${index + 1} of page ${pageIndex + 1}`);
      });
      (page.validators ?? []).forEach((validator, index) => {
        scan(validator.rules, `questionPages[${pageIndex}].validators[${index}]`, `validator ${index + 1} of page ${pageIndex + 1}`);
      });
    });
    (set.pageTriggers ?? []).forEach((trigger, index) => {
      scan(trigger.rules, `pageTriggers[${index}]`, `page trigger ${index + 1}`);
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
