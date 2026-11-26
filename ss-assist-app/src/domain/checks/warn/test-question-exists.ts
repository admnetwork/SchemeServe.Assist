import { isBlank } from "../../question-set/blank";
import { isMultiRow } from "../../question-set/control-types";
import type { NameIndex } from "../../question-set/names";
import type { QuestionSet, Rule } from "../../question-set/types";
import { pageLabel } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// The save writes the test question of each question trigger, validator, and page trigger rule as it is, with no
// check (QuestionSetSerializerService.cs:1270-1290, :1300-1310, :1425-1435). The save validation reads no rule
// (QuestionSetsService.cs:341-472). The read copies the name as it is (TemplateParser.cs:186, :215, :503, :577,
// SER:446). Only the read of a validator compares it with the names of its page. validator-target-exists covers that.
//
// The quote resolves the name. This check copies the quote, and gives the widest match where Core is not exact:
// - The quote selects the test question name, or the field name of a Field rule (RuleEvaluationService.cs:93). It
//   looks up the answer with TryGetAnswer (RuleEvaluationService.cs:141), which matches with OrdinalIgnoreCase
//   (Answers.cs:62, :70-81). So the match here ignores case. JavaScript toUpperCase stands for .NET
//   OrdinalIgnoreCase. It can differ for a few non-ASCII characters only, and then it matches more names.
// - The answers hold the names of every page, so a rule matches a name of any page. One quote reads only the pages
//   and questions that it shows for its quote type (ValidationData.cs:72-96), so the check matches more names than
//   one quote reads.
// - A question form name, a "<question>_<column>" name, and a composite name that Core generates are answer names
//   (QuestionSetsService.cs:403-413, QuoteController.cs:247-264, ValidationData.cs:385-400).
// - A multi-row question has the answers "<question>_RowCount" and "<question>_DeletedRowCount" (TableChild.cs:10-11,
//   MultiRowIterator.cs:83, :103). The quote reads them from the request answers
//   (InternalValidationServiceDataProcessor.cs:78-108), so TryGetAnswer finds them with the same case-insensitive match.
// - The quote changes a bare column name to "<question>_<column>" when a multi-row question has that column
//   (ValidationData.cs:117-127, :792-804). The check accepts a bare column name of any question. Core is not
//   exact for a column of a question that is not multi-row, so the check takes the wider match.
// - The serializer adds the calculation page when the set has no page with the id PageCalculation (SER:924-936).
//   Its question names then match. NameIndex.addedByCore holds them.
// A blank name gets no finding, because required-fields reports it (Rule.cs:77-78).
//
// Limit: for a rule with the value type Field, the quote compares the answer that testValue names, not the answer of
// the test question (ValidationData.cs:847-850, RuleEvaluationService.cs:93). This check reads testQuestionName only.
// So the effect text states only that no answer has the name. It does not state what the rule compares.

// "SchemeServe does not add that name" means that the name is not one that Core generates. See the rules above.
const EFFECT =
  "SchemeServe does not add that name either. SchemeServe saves the rule and shows no error, and a new quote has no answer with that name.";

// The answer suffixes of a multi-row question. TableChild.cs:10-11.
const ROW_COUNT_SUFFIXES: readonly string[] = ["_RowCount", "_DeletedRowCount"];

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
      if (question.formName !== null && isMultiRow(question.controlType)) {
        for (const suffix of ROW_COUNT_SUFFIXES) names.add(fold(`${question.formName}${suffix}`));
      }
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
    "SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:141; SchemeServe.QuoteApi/Models/Answers.cs:62, :70-81",
  title: "Each trigger and validator rule tests a question in the scheme",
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
          message: `Rule ${index + 1} of ${owner} tests "${name ?? ""}", but no question or column in the scheme has that name. ${EFFECT}`,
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
