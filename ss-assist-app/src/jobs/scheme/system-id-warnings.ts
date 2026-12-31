import { newSystemId, oldSystemId, type ChangeSystemId } from "../../domain/change/one-change";
import type { Issue } from "../../domain/proposal";
import { formNames } from "../../domain/question-set/names";
import type { QuestionSet } from "../../domain/question-set/types";

// The warnings of a system id change, slice 15 Task 14. Spec: docs/specs/doing/slice-15-system-id-change.md, "Warnings".
// A warning shows when it applies. It never blocks sign-off. Source: ../SchemeServe.Core.

export const WARNING_IDS = {
  existingCases: "scheme-edit:system-id-warning:existing-cases",
  acturis: "scheme-edit:system-id-warning:acturis",
  reportColumns: "scheme-edit:system-id-warning:report-columns",
} as const;

// Each Acturis quote writes the answers ActurisReference and ActurisRFQId (ActurisRequestInputMapper.cs:97-101). So a set
// with one of these questions has Acturis pages. Core keeps no other Acturis mark on a scheme. A set without them can
// still have Acturis pages: the QuoteApi drops an answer when the set has no question with that name
// (QuoteApi/BLL/CaseRecordCreationService.cs:495-500). So a system id with an Acturis section name gives a "may" warning.
const ACTURIS_QUESTIONS = ["ACTURISREFERENCE", "ACTURISRFQID"];

// The section names that the Acturis mappers put before a question key. The request mapper finds a system id that ends
// with or holds "<section><key>" (ActurisRequestInputMapper.cs:179-205). The response mapper finds a system id that starts
// with it (ActurisResponseOutputMapper.cs:368-402). The names are Package.PackageNames (ActurisQuoteRequest.cs:111-153)
// that the request mapper uses. The match uses case, as the C# string match does.
const ACTURIS_SECTIONS = [
  "AllRisks", "Benefit", "BookDebts", "Building", "BusinessInterruption", "Contents", "DeteriorationOfStock", "Employee",
  "EmployersLiability", "Fidelity", "Glass", "GoodsInTransit", "GroupPersonalAccident", "IndividualPersonalAccident",
  "LandlordsFixturesAndFittings", "LegalExpenses", "LossOfLicence", "Money", "Premises", "PublicLiability", "RentPayable",
  "RentReceivable", "Safe", "ShopFront", "ShopsAndSalons", "SpecifiedItem", "Stock", "TenantsImprovements", "Terrorism",
];

export const WARNING_TEXT = {
  casesTitle: "Existing cases keep their answers under the old system id",
  casesVisible: "This scheme is visible, so it can have cases.",
  casesHidden: "This scheme is hidden. It may have cases from the time when it was visible.",
  casesUnknown: "Assist did not read if this scheme is visible, so it may have cases.",
  casesTail: (names: string) => `Assist changes no case. A case keeps its answer under the old system id: ${names}.`,
  acturisTitle: "Acturis: a changed system id can break the Acturis name match",
  acturisMayTitle: "Acturis: a changed system id may break the Acturis name match",
  acturisReason:
    "This scheme has Acturis pages, because it has the question ActurisReference or ActurisRFQId. " +
    "Acturis finds each question by a part of its system id. Assist does not change the Acturis match. " +
    "After the change, Acturis can find no question, or a different question.",
  acturisSections: "System ids with an Acturis section name: ",
  acturisMayReason:
    "Assist cannot tell if this scheme has Acturis pages. Acturis finds each question by a part of its system id. " +
    "If this scheme has Acturis pages, Acturis may find no question, or a different question, after the change.",
  reportTitle: "Report columns that name an old system id do not change",
  // The report column routes are AdmOnlyAccess (ReportColumnsController.cs:16, UserAccessAttributes.cs:12-16).
  // Administrators.json:1197-1218 gives Administrators no read of /reports/{reportId}/columns.
  reportReason: (names: string) =>
    "Report columns belong to the account, not to the scheme. Assist does not read them, so it cannot find the columns that name an old system id. " +
    `Assist does not change a report column. Examine the report columns for each old system id: ${names}.`,
} as const;

export type WarningInput = { set: QuestionSet; changes: readonly ChangeSystemId[]; hidden: boolean | null | undefined };

const pair = (change: ChangeSystemId) => `${oldSystemId(change)} to ${newSystemId(change)}`;
const hasSection = (name: string) => ACTURIS_SECTIONS.some((section) => name.includes(section));

function warning(id: string, title: string, reason: string): Issue {
  return { id, title, reason, blocking: false };
}

// The warnings for the changes. set is the set before the changes. hidden is the Disabled flag of the scheme, or null
// or undefined when Assist did not read it.
export function systemIdWarnings({ set, changes, hidden }: WarningInput): Issue[] {
  const oldNames = changes.map(oldSystemId).join(", ");
  const issues: Issue[] = [];
  // Core has no case count that an Administrator can read without case data: GET /cases sends Case records, at least one
  // for each page (CasesController.cs:32-55, PageOptions.cs:36). So the warning shows for each change. Disabled hides a
  // scheme only from users who are not administrators (SchemesDb.cs:83-86, :197-216), and old cases can still renew.
  const lead = hidden === false ? WARNING_TEXT.casesVisible : hidden === true ? WARNING_TEXT.casesHidden : WARNING_TEXT.casesUnknown;
  issues.push(warning(WARNING_IDS.existingCases, WARNING_TEXT.casesTitle, `${lead} ${WARNING_TEXT.casesTail(oldNames)}`));
  const matched = changes.filter((change) => hasSection(oldSystemId(change)) || hasSection(newSystemId(change)));
  if (matched.length > 0) {
    const known = [...formNames(set)].some((name) => ACTURIS_QUESTIONS.includes(name.toUpperCase()));
    const reason = `${known ? WARNING_TEXT.acturisReason : WARNING_TEXT.acturisMayReason}\n${WARNING_TEXT.acturisSections}${matched.map(pair).join(", ")}`;
    issues.push(warning(WARNING_IDS.acturis, known ? WARNING_TEXT.acturisTitle : WARNING_TEXT.acturisMayTitle, reason));
  }
  issues.push(warning(WARNING_IDS.reportColumns, WARNING_TEXT.reportTitle, WARNING_TEXT.reportReason(oldNames)));
  return issues;
}
