// The prompt of a request in words on cases: the case-request task of the act route, and E6 (eval/prompt.ts).
// It is the one source of the fixed part and of the user message. E6 sends the messages of this module with the model
// part of each case context, so E6 measures the prompt that the act route sends.
// Spec: docs/specs/doing/slice-4-case-status.md, "Requests in words".
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one CaseRequest, the labels, and the rules. It is the same for
//    each request.
// 2. The user message: the curated context (today, the open scheme id, the open case id), then the request.

import { CASE_REQUEST_CONTEXT_KEYS, type CaseRequestModelContext } from "../../domain/case/case-request-context";
import { CASE_REQUEST_TEXT_MAX } from "../../domain/case/case-request";
import { CASE_REQUEST_SCHEMA } from "../../domain/case/case-request-schema";
import { CASE_DATE_TYPES, CASE_TYPES, READ_ONLY_STATUSES, TARGET_STATUSES } from "../../domain/case/statuses";
import type { ChatMessage } from "../model";

// The name of the schema for the response_format method, and of the tool for the tools method.
export const CASE_REQUEST_OUTPUT_NAME = "case_request";

const quoted = (labels: readonly string[]): string => labels.map((label) => JSON.stringify(label)).join(", ");

const TASK = [
  "You help an underwriter find and change insurance cases in SchemeServe Assist.",
  "The underwriter types a request in plain words. You choose exactly one case action as one JSON object.",
  "Code checks the action and runs it. Code reads every list and record. You never give a record, a list, a client, or the status before a change.",
  "A status change is only a proposal. The person must press Confirm. Your action never confirms a change, and a typed yes never confirms.",
  "The user message gives the context, and then the request. today is the date of today. schemeId is the open scheme, and caseId is the open case. Each is null when nothing is open.",
].join("\n");

const LABELS = [
  "Labels:",
  `- Target statuses, which a status change can set: ${quoted(TARGET_STATUSES)}.`,
  `- Read-only statuses, which a list can filter by and a status change cannot set: ${quoted(READ_ONLY_STATUSES)}.`,
  `- Record types: ${quoted(CASE_TYPES)}. "First Premium" is new business.`,
  `- Date types of a list: ${quoted(CASE_DATE_TYPES)}. CreatedDate is the date that the record was made. ModifiedLastDate is the date of the last change. InceptionDate is the start of cover. RenewalDate is the renewal date.`,
].join("\n");

const RULES = [
  "Rules:",
  '1. "list-scheme-cases" lists the case records of the open scheme. Use it when the request asks to find, show, or list cases by status, type, or date. A request to show the cases at a status is a list, not a status change.',
  '2. In a list, give only the filters that the request names. "statuses" takes target statuses and read-only statuses. "types" takes record types.',
  '3. "from" and "to" are dates as YYYY-MM-DD. Calculate them from today. Both include the whole day. A week starts on Monday. Give "to" only when the request gives an end, such as a week, a month, a day, or a date. Give "dateType" only when the request means a date other than the date that the record was made.',
  '4. "search-clients" searches the clients by name. text is the part of the name that the request gives, as the person typed it. Do not add, remove, or correct a word.',
  '5. "open-case" opens one case. Use it only when the request gives the case id, which is a number, and asks to open or go to that case.',
  '6. "propose-status" proposes a new status for one case. status is one target status. Give caseId only when the request gives a case id. When the request says "this case", "it", or "the open case", give no caseId.',
  '7. "Invited" is the status "Pending". "Not taken up" is "NTU". A verb names a status: cancel is "Cancelled", decline is "Declined", lapse is "Lapsed".',
  `8. Error and Imminent are read-only. A request to set a case to Error or Imminent gets "none".`,
  "9. Do not refuse a status change because no case is open, because of the environment, or because of the access of the person. Code checks these.",
  '10. Use "none" for a quote, a requote, an adjustment, a renewal, a change to an answer, a payment, a claim, a change to a client, a referral clear, or any request that no other kind fits.',
  `11. The reason of "none" says in one or two short sentences what Assist cannot do. It has no more than ${CASE_REQUEST_TEXT_MAX} characters.`,
  "12. Never invent an id. Each case id comes from the request.",
  "13. Write each label exactly as the labels above spell it, with the same capital letters and spaces.",
  "14. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function caseRequestFixedPart(): string {
  return [TASK, "The JSON schema of the case action:", JSON.stringify(CASE_REQUEST_SCHEMA), LABELS, RULES].join("\n\n");
}

// The context in the fixed key order, so that the same context gives the same text.
function contextText(context: CaseRequestModelContext): string {
  return JSON.stringify(Object.fromEntries(CASE_REQUEST_CONTEXT_KEYS.map((key) => [key, context[key]])));
}

// The messages for one request. context is the curated context that the act route read.
export function caseRequestMessages(context: CaseRequestModelContext, request: string): ChatMessage[] {
  return [
    { role: "system", content: caseRequestFixedPart() },
    { role: "user", content: `The context:\n${contextText(context)}\n\nThe request:\n${request}` },
  ];
}
