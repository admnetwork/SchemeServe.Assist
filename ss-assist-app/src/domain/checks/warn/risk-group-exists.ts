import { hasText } from "../../question-set/blank";
import type { QuestionSet } from "../../question-set/types";
import { capitalize } from "../name-collisions";
import { failed, notEvaluated, passed, type Check, type Finding } from "../types";

// At publish, Core looks up the risk group of each page question by name. A group matches when its Name or its
// ReportName equals the value. The match is case-sensitive (C# string ==). A null or empty value means no group,
// and Core skips the lookup. A value of white space only is not skipped. When no group matches, Core files the
// question under risk group 0 and gives no error (QuestionSetsData.cs:557-576).
// The spec also names discounts and charges. Core does not resolve their risk group at publish: it copies the value
// to the template (QuestionSetSerializerService.cs:1237, :1256). This check uses the same match for them.
// TableColumn has no RiskGroup property in Core (QSA/Models/QuestionSets/TableColumn.cs), so a column has nothing to check.

const NO_MATCH = "No risk group has that name or report name";

// The names that Core's lookup accepts: the name and the report name of each risk group.
function groupNames(set: QuestionSet): ReadonlySet<string> {
  const names = new Set<string>();
  for (const group of set.riskGroups) {
    if (typeof group.name === "string") names.add(group.name);
    if (typeof group.reportName === "string") names.add(group.reportName);
  }
  return names;
}

// True when Core's lookup runs for the value and finds no group.
function isMissing(value: string | null | undefined, names: ReadonlySet<string>): value is string {
  return typeof value === "string" && value !== "" && !names.has(value);
}

export const riskGroupExists: Check = {
  id: "risk-group-exists",
  level: "warn",
  source: "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:557-576",
  title: "Each risk group that a question, discount, or charge names exists",
  run: ({ set, riskGroupsRead }) => {
    if (!riskGroupsRead) return notEvaluated("The risk groups were not read.");
    const names = groupNames(set);
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        const path = `questionPages[${pageIndex}].questions[${questionIndex}]`;
        const owner = `the question at page ${pageIndex + 1}, question ${questionIndex + 1}`;
        if (isMissing(question.riskGroup, names)) {
          findings.push({
            target: hasText(question.formName) ? question.formName : `${path}.riskGroup`,
            message: `${capitalize(owner)} names the risk group "${question.riskGroup}". ${NO_MATCH}, so at the next publish Core files the question under risk group 0, without an error.`,
          });
        }
        const items = [
          ...(question.modifiers ?? []).map((item, index) => ({ item, label: `Discount ${index + 1}`, path: `${path}.modifiers[${index}]` })),
          ...(question.charges ?? []).map((item, index) => ({ item, label: `Charge ${index + 1}`, path: `${path}.charges[${index}]` })),
        ];
        for (const { item, label, path: itemPath } of items) {
          if (!isMissing(item.riskGroup, names)) continue;
          findings.push({
            target: `${itemPath}.riskGroup`,
            message: `${label} of ${owner} names the risk group "${item.riskGroup}". ${NO_MATCH}. Core saves and publishes it without an error.`,
          });
        }
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
