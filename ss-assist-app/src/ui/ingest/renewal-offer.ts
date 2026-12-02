import { recordText } from "../../domain/rule-test/case";
import type { OpenCase } from "../case/useOpenCase";
import type { AdjustmentOffer } from "./adjustment-offer";
import type { AdjustTarget } from "./useIngest";

// Whether the drop offers the purpose "Renewal" (slice 5 Task 17, artboard S11). CreateRenewal refuses a scheme that is
// not Renewable (QA/BLL/CaseRecordCreationService.cs:249-252, SchemesApi/Models/Schemes/Scheme.cs:75). It refuses a
// latest record that is not On Cover (:255-260). It also refuses a record before its renewable date (:261-262).
// RenewableFromDate is not in Core's source, so Assist leaves that check to Core.
// Assist offers the renewal only on a renewable scheme, with an On Cover case of that scheme open, and with the answers
// of its latest record read. Otherwise the reason shows, with the two conditions. The case values stay in memory.

const CONDITIONS = "A renewal needs a renewable scheme and an On Cover case.";

export const RENEWAL_OFFER_TEXT = {
  offered: (caseId: number, caseRecordId: number) => `A renewal of case ${caseId}, from its latest record ${caseRecordId}.`,
  notRenewable: `This scheme is not renewable. ${CONDITIONS}`,
  unknown: `Assist could not read whether this scheme is renewable. ${CONDITIONS}`,
  noCase: `Open an On Cover case of this scheme first. ${CONDITIONS}`,
  otherScheme: (caseId: number) => `Case ${caseId} belongs to another scheme. ${CONDITIONS}`,
  notOnCover: (caseId: number, status: string) => `Case ${caseId} is at ${status}. ${CONDITIONS}`,
  noStatus: (caseId: number) => `Case ${caseId} has no status. ${CONDITIONS}`,
  noAnswers: (caseId: number) => `Assist could not read the answers of case ${caseId}. Open the case again.`,
} as const;

// renewable is the Renewable flag of the open scheme's record, or null when Assist did not read it.
export function renewalOffer(openCase: OpenCase | undefined, schemeId: number | undefined, renewable: boolean | null): AdjustmentOffer {
  if (renewable === false) return { offered: false, reason: RENEWAL_OFFER_TEXT.notRenewable };
  if (renewable === null) return { offered: false, reason: RENEWAL_OFFER_TEXT.unknown };
  if (openCase === undefined) return { offered: false, reason: RENEWAL_OFFER_TEXT.noCase };
  const { caseId, record } = openCase;
  if (record.schemeId !== schemeId) return { offered: false, reason: RENEWAL_OFFER_TEXT.otherScheme(caseId) };
  const status = recordText(record, "Status");
  if (status === null) return { offered: false, reason: RENEWAL_OFFER_TEXT.noStatus(caseId) };
  if (status !== "On Cover") return { offered: false, reason: RENEWAL_OFFER_TEXT.notOnCover(caseId, status) };
  if (!openCase.answers.ok) return { offered: false, reason: RENEWAL_OFFER_TEXT.noAnswers(caseId) };
  const target: AdjustTarget = {
    purpose: "renewal",
    caseId,
    caseRecordId: record.caseRecordId,
    answers: openCase.answers.answers,
    inceptionDate: recordText(record, "InceptionDate"),
    expiryDate: recordText(record, "ExpiryDate"),
  };
  return { offered: true, text: RENEWAL_OFFER_TEXT.offered(caseId, record.caseRecordId), target };
}
