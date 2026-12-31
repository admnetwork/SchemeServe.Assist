import { CONVERT_MAX_BYTES, SUBMISSION_MAX_CHARACTERS, type SubmissionRefusal } from "../../domain/ingest/submission";
import type { QuoteRequestRefusal } from "../../domain/quote/quote-request";
import type { ConvertRefusal } from "./convert-file";

// The words of a drop that Assist refuses. They name no value of the submission.

const LIMIT = SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB");

export const REFUSAL: Record<SubmissionRefusal, string> = {
  kind: "Assist cannot read this kind of file. Use a .txt, .md, .pdf, .docx, or .json file, or paste the text.",
  empty: "The submission has no text.",
  "too-long": `The submission has more than ${LIMIT} characters.`,
};

// The edited text of a submission.
export const EDITS_WAIT = "A run uses the submission now. Wait for its end, then press Use edits again.";
export const EDITS_ARE_REQUEST = "The text is now the JSON body of a quote call. Remove the submission, then paste that text as a new one.";

// The refusal of a whole quote request. It names the answer or the ids, never a value of the body.
export function quoteRequestRefusalText(refusal: QuoteRequestRefusal): string {
  switch (refusal.kind) {
    case "not-json":
      return "The quote request is not valid JSON.";
    case "not-object":
      return "The quote request must be one JSON object.";
    case "too-long":
      return `The quote request has more than ${LIMIT} characters.`;
    case "both-ids":
      return "The body has a SchemeId and a CaseId. A new business body has a SchemeId only. An adjustment or a renewal body has a CaseId only.";
    case "no-ids":
      return "The body has no SchemeId and no CaseId.";
    case "pick-new-business":
      return "The body has a SchemeId, so it is new business. Pick New business, then drop the body again.";
    case "other-case":
      return refusal.open === undefined
        ? `The body is for case ${refusal.given}, and no case is open. Open case ${refusal.given}, then pick Adjustment or Renewal.`
        : `The body is for case ${refusal.given}, but the open case is ${refusal.open}. Open case ${refusal.given}, then pick Adjustment or Renewal.`;
    case "not-case-id":
      return "The CaseId of the body is not a case id. Use a whole number.";
    case "pick-case-purpose":
      return `The body is for case ${refusal.caseId}, so it is an adjustment or a renewal. Pick Adjustment or Renewal, then drop the body again.`;
    case "other-scheme":
      return `The body is for scheme ${refusal.given}, but the open scheme is ${refusal.open}.`;
    case "not-scheme-id":
      return "The SchemeId of the body is not a scheme id. Use a whole number.";
    case "no-answers":
      return "The body has no Answers list.";
    case "no-name":
      return `Answer ${refusal.position} has no questionName text.`;
    case "value":
      return `The value of ${refusal.name} is not text or null. Assist does not change a number or a true or false value to text. Put the value in quotes.`;
    case "duplicate":
      return `Two answers have the same name: ${refusal.names.join(" and ")}.`;
    case "with-other-files":
      return "Drop a quote request on its own, with no other file.";
  }
}

// The refusal of a body for the open case when the drop offers no adjustment and no renewal. reason is the reason of
// the off offer, or null when the drop has none.
export function quoteRequestCaseOffText(caseId: number, reason: string | null): string {
  const lead = `The body is for case ${caseId}, so it is an adjustment or a renewal. Assist offers no adjustment and no renewal of this case.`;
  return reason === null ? lead : `${lead} ${reason}`;
}

export const UNREADABLE_FILE = "Assist could not read the file.";

export const NO_SCHEME_OPEN = "Open a scheme before you drop a quote request.";

export const CONVERT_REFUSAL: Record<ConvertRefusal, string> = {
  kind: "Assist converts a PDF or a DOCX file only.",
  "too-large": `The file is larger than ${CONVERT_MAX_BYTES / (1024 * 1024)} MiB.`,
  "not-convertible": "Assist could not get text from the file. A file of scanned pages has no text. Paste the text instead.",
  "too-long": `The converted text has more than ${LIMIT} characters.`,
  failed: "The file conversion failed. Try again, or paste the text.",
  "session-ended": "Your session ended. Sign in again, then try again.",
  forbidden: "You are not allowed to convert files in Assist.",
  "reader-unavailable": "Assist could not load the PDF reader. Reload the page, then try again, or paste the text.",
};
