// The replies of a request in words on cases. Spec: docs/specs/doing/slice-4-case-status.md, "Requests in words".
// Plan Task 16. Each reply comes from a fixed template for its kind, in the words of artboard C08. Code fills it with
// labels, dates, and ids that code checked. A reply never holds the search text or a client name.
// The one exception is none: its template marks the reason of the model as the model's own text.
import type { ListSchemeCasesRequest } from "../../domain/case/case-request";
import { isTargetStatus, statusPickerLabel, type CaseDateType } from "../../domain/case/statuses";
import { findDateText } from "./find-format";

// Fixed texts of the request loop. A text holds no value from model text.
export const CASE_REQUEST_TEXT = {
  unreachable: "Assist could not reach the Assist server.",
  unreadableReply: "The Assist server sent a reply that Assist cannot read.",
  noRequest: "The model gave a reply that Assist cannot read. Nothing changed. Send the request again, or say it in other words.",
  badReply: "The model gave a reply that Assist cannot read. Send the request again, or say it in other words.",
  modelDown: "The model service did not answer. Send the request again later.",
  busy: "The model service is busy. Wait a minute, then send the request again.",
  // too_large: the body size limit of the act route.
  tooLarge: "The request is too large for the Assist server. Assist did not call the model.",
  // too_large_for_model and too-large: the estimate of the prompt, or the model window.
  tooLargeForModel: "The request is too large for one model call. Assist did not call the model.",
  failed: "The Assist server did not return a case action.",
  unexpected: "Assist stopped because of an unexpected error.",
  otherSession: "The session changed during the request. Send the request again.",
  search:
    "I searched the clients by the name in your request. The Client name tab shows the clients that match. Pick a client to see its case records.",
  // Artboard C08.
  typedYes: "A typed yes does not confirm. Press Confirm in the proposal when you have read the step and its notes.",
  noWrite: "I have not changed anything, and a reply from you will not change anything either. Only Confirm in the proposal writes.",
  referred: "The case is referred. See the notes.",
  blocked: "The proposal has an issue that blocks sign-off.",
} as const;

// The words of a date type in a list reply.
const DATE_TYPE_WORDS: Record<CaseDateType, string> = {
  CreatedDate: "created",
  ModifiedLastDate: "last modified",
  InceptionDate: "inception",
  RenewalDate: "renewal due",
};

function statusWords(status: string): string {
  return isTargetStatus(status) ? statusPickerLabel(status) : status;
}

// The reply to a list request. The filters that the request did not name are clear.
export function listReply(request: ListSchemeCasesRequest): string {
  const parts: string[] = [];
  if (request.statuses) parts.push(`status ${request.statuses.map(statusWords).join(" or ")}`);
  if (request.types) parts.push(`type ${request.types.join(" or ")}`);
  if (request.from !== undefined || request.to !== undefined) {
    const range = [request.from !== undefined ? `from ${findDateText(request.from)}` : "", request.to !== undefined ? `to ${findDateText(request.to)}` : ""];
    parts.push(`${DATE_TYPE_WORDS[request.dateType ?? "CreatedDate"]} ${range.filter((part) => part !== "").join(" ")}`);
  }
  const tail = "You can change each filter.";
  if (parts.length === 0) return `I cleared the filters of the case list. The list shows every case record of the scheme. ${tail}`;
  return `I set the filters of the case list: ${parts.join(", ")}. The list shows the case records that match. ${tail}`;
}

// The reply to a status request, as in artboard C08. opened is true when the request opened the case.
export function proposeReply(input: { caseId: number; status: string; opened: boolean; referred: boolean; ready: boolean }): string {
  const lead = input.opened
    ? `I opened case ${input.caseId} and built a proposal to set its latest record to ${input.status}.`
    : `I built a proposal to set the latest record of case ${input.caseId} to ${input.status}.`;
  const words = [lead];
  if (input.referred) words.push(CASE_REQUEST_TEXT.referred);
  if (!input.ready) words.push(CASE_REQUEST_TEXT.blocked);
  words.push(CASE_REQUEST_TEXT.noWrite);
  return words.join(" ");
}

// The reply to a request that Assist did not run. A reason from the check is fixed text. A reason from the model is
// marked as the model's own words.
export function notRunReply(reason: string, from: "model" | "check"): string {
  if (from === "check") return `I did not run the request. ${reason} Nothing changed.`;
  return `I did not run the request. The model gave this reason, in its own words: “${reason}” Nothing changed.`;
}

// A typed confirmation word. It never confirms. With a status proposal in the session, it gets the reply of C08 and
// no model call.
const CONFIRM_WORDS = /^(yes|y|yeah|yep|ok|okay|sure|confirm|confirmed|go|go ahead|do it|apply|apply it|proceed)[.!\s]*$/i;

export function isTypedConfirm(text: string): boolean {
  return CONFIRM_WORDS.test(text.trim());
}
