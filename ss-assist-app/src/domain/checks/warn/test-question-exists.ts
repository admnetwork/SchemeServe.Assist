import { isBlank } from "../../question-set/blank";
import type { NameIndex } from "../../question-set/names";
import type { QuestionSet, Rule } from "../../question-set/types";
import { failed, passed, type Check, type Finding } from "../types";

// The save writes the test question of each question trigger, validator, and page trigger rule as it is, with no
// check (QuestionSetSerializerService.cs:1270-1290, :1300-1310, :1425-1435). The save validation reads no rule
// (QuestionSetsService.cs:341-472). The read copies the name as it is (TemplateParser.cs:186, :215, :503, :577,
// SER:446). Only the read of a validator compares it with the names of its page. validator-target-exists covers that.
//
// The quote resolves the name. This check copies the quote, and gives the widest match where Core is not exact:
// - The quote looks up the answer by the name with a case-insensitive match (RuleEvaluationService.cs:93, :138,
//   Answers.cs:60-63, :70-81). So the match here ignores case. JavaScript toUpperCase stands for .NET
//   OrdinalIgnoreCase. It can differ for a few non-ASCII characters only, and then it matches more names.
// - The answers hold the names of every page, so a rule matches a name of any page.
// - A question form name, a "<question>_<column>" name, and a composite name that Core generates are answer names
//   (QuestionSetsService.cs:403-413, QuoteController.cs:247-264, ValidationData.cs:385-400).
// - The quote changes a bare column name to "<question>_<column>" when a multi-row question has that column
//   (ValidationData.cs:117-127, :792-804). The check accepts a bare column name of any question. Core is not
//   exact for a column of a question that is not multi-row, so the check takes the wider match.
// - The serializer adds the calculation page when the set has no page with the id PageCalculation (SER:924-936).
//   Its question names then match. NameIndex.addedByCore holds them.
// A blank name gets no finding, because required-fields reports it (Rule.cs:77-78).

const EFFECT = "Core saves the rule without an error, and at quote time the rule tests an empty answer.";

function fold(name: string): string {
  return name.toUpperCase();
}

// Every name that a rule can test, folded. See the rules above.
function testNames(set: QuestionSet, nameIndex: NameIndex): ReadonlySet<string> {
  const names = new Set<string>();
  for (const entry of nameIndex.entries) names.add(fold(entry.name));
  for (const entry of nameIndex.addedByCore) names.add(fold(entry.name));
  for (const page of set.questionPages ?? []) {
    for (const question of page.questions ?? []) {
      for (const column of question.columns ?? []) {
        if (column.formName !== null) names.add(fold(column.formName));
      }
    }
  }
  return names;
}

export const testQuestionExists: Check = {
  id: "test-question-exists",
  level: "warn",
  source:
    "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1270-1290, :1300-1310, :1425-1435; " +
    "SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:93, :138; SchemeServe.QuoteApi/Models/Answers.cs:60-63",
  title: "Each trigger and validator rule tests a question of the set",
  run: ({ set, nameIndex }) => {
    const names = testNames(set, nameIndex);
    const findings: Finding[] = [];
    // Add a finding for each rule of the list that tests a name that the set does not have.
    const scan = (rules: Rule[] | null | undefined, path: string, owner: string) => {
      (rules ?? []).forEach((rule, index) => {
        const name = rule.testQuestionName;
        if (isBlank(name) || names.has(fold(name ?? ""))) return;
        findings.push({
          target: `${path}.rules[${index}].testQuestionName`,
          message: `Rule ${index + 1} of ${owner} tests "${name ?? ""}". No question or column of the set has that name, and Core does not add it. ${EFFECT}`,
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
