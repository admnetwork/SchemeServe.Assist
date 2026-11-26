import { hasText, isBlank } from "../../question-set/blank";
import type { QuestionSet } from "../../question-set/types";
import { capitalize } from "../name-collisions";
import { failed, notEvaluated, passed, type Check, type Finding } from "../types";

// At publish, Core looks up the risk group of each page question by name. A group matches when its Name or its
// ReportName equals the value. The match is case-sensitive (C# string ==). Core skips the lookup for a null or empty
// value (QuestionSetsData.cs:562-566). A value of white space only is looked up. When no group matches, Core files the
// question under risk group 0 and gives no error (QuestionSetsData.cs:576).
//
// A blank value (null, empty, or white space only) is not a finding. Core files such a question under risk group 0.
// Nic confirmed on 2026-11-26 that this result is intended, because a rule or a rating file formula fills it.
// A value that is not blank and matches no group is a finding.
//
// Not checked here:
// - A column. TableColumn has no RiskGroup property in Core (QSA/Models/QuestionSets/TableColumn.cs).
// - A discount or a charge. The Question Sets API writes its risk group back to the template XML unchanged
//   (QSA/BLL/QuestionSetSerializerService.cs:1237, :1256), so Core does not change the set. The value has its effect
//   at quote time, with a case-insensitive match on the group name only
//   (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1630-1634, :1703, :1731). This is a candidate check for slice 5.
// A question with no form name gives no finding, because required-fields reports it.

// The names that Core's lookup accepts: the name and the report name of each risk group.
function groupNames(set: QuestionSet): ReadonlySet<string> {
  const names = new Set<string>();
  for (const group of set.riskGroups) {
    if (typeof group.name === "string") names.add(group.name);
    if (typeof group.reportName === "string") names.add(group.reportName);
  }
  return names;
}

// True when the value is not blank and no group has it as its name or report name.
function isMissing(value: string | null | undefined, names: ReadonlySet<string>): value is string {
  return !isBlank(value) && !names.has(value as string);
}

export const riskGroupExists: Check = {
  id: "risk-group-exists",
  level: "warn",
  source: "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:557-576",
  title: "Each risk group that a page question names exists",
  run: ({ set, riskGroupsRead }) => {
    if (!riskGroupsRead) return notEvaluated("The risk groups were not read.");
    const names = groupNames(set);
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        if (!hasText(question.formName) || !isMissing(question.riskGroup, names)) return;
        const owner = `the question at page ${pageIndex + 1}, question ${questionIndex + 1}`;
        findings.push({
          target: question.formName,
          message: `${capitalize(owner)} names the risk group "${question.riskGroup}". No risk group has that name or report name, so at the next publish Core files the question under risk group 0, without an error.`,
        });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
