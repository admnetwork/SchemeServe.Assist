import { recordText } from "../../domain/rule-test/case";
import type { OpenCase } from "../case/useOpenCase";
import type { AdjustmentOfferView } from "./SubmissionDrop";
import type { AdjustTarget } from "./useIngest";

// Whether the drop offers the purpose "Adjustment" (slice 5 Task 16). Core refuses an adjustment unless the latest record
// is On Cover (QA/BLL/CaseRecordCreationService.cs:188-197). Assist offers it only with such a case of the open scheme
// open, and with the answers of its latest record read. Otherwise the reason shows. The case values stay in memory.

export const ADJUSTMENT_OFFER_TEXT = {
  offered: (caseId: number, caseRecordId: number) => `An adjustment of case ${caseId}, from its latest record ${caseRecordId}.`,
  noCase: "Open an On Cover case of this scheme first.",
  otherScheme: (caseId: number) => `Case ${caseId} belongs to another scheme. Open an On Cover case of this scheme.`,
  notOnCover: (caseId: number, status: string) => `Case ${caseId} is at ${status}. An adjustment needs an On Cover case.`,
  noStatus: (caseId: number) => `Case ${caseId} has no status. An adjustment needs an On Cover case.`,
  noAnswers: (caseId: number) => `Assist could not read the answers of case ${caseId}. Open the case again.`,
} as const;

export type AdjustmentOffer = { offered: true; text: string; target: AdjustTarget } | { offered: false; reason: string };

export function adjustmentOffer(openCase: OpenCase | undefined, schemeId: number | undefined): AdjustmentOffer {
  if (openCase === undefined) return { offered: false, reason: ADJUSTMENT_OFFER_TEXT.noCase };
  const { caseId, record } = openCase;
  if (record.schemeId !== schemeId) return { offered: false, reason: ADJUSTMENT_OFFER_TEXT.otherScheme(caseId) };
  const status = recordText(record, "Status");
  if (status === null) return { offered: false, reason: ADJUSTMENT_OFFER_TEXT.noStatus(caseId) };
  if (status !== "On Cover") return { offered: false, reason: ADJUSTMENT_OFFER_TEXT.notOnCover(caseId, status) };
  if (!openCase.answers.ok) return { offered: false, reason: ADJUSTMENT_OFFER_TEXT.noAnswers(caseId) };
  const target: AdjustTarget = {
    purpose: "adjustment",
    caseId,
    caseRecordId: record.caseRecordId,
    answers: openCase.answers.answers,
    inceptionDate: recordText(record, "InceptionDate"),
    expiryDate: recordText(record, "ExpiryDate"),
  };
  return { offered: true, text: ADJUSTMENT_OFFER_TEXT.offered(caseId, record.caseRecordId), target };
}

// The view of the offer for the drop, with no case values.
export function offerView(offer: AdjustmentOffer): AdjustmentOfferView {
  return offer.offered ? { offered: true, text: offer.text } : { offered: false, reason: offer.reason };
}
