// The Clef decision of a status in words: the case-status task of the act route, and the Clef run of E6
// (eval/prompt.ts). Clef picks one of the 10 target statuses from the request text alone.
// Spec: docs/specs/doing/slice-4-case-status.md, "Decisions for this slice": E6 measures Clef on the status alone.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for Clef calls"):
// - Clef gets the 10 labels of TARGET_STATUSES as the answers, never the picker text "Pending (Invited)".
// - An answer id passes Clef's id pattern: letters, digits, "_", ".", and "-". A label with a space gets a fixed id
//   with "_" for the space. CASE_STATUS_ANSWER_IDS is the one map from label to id, and statusOfAnswerId maps back.
// - The state is the request text only. It holds no answer, no record, and no client name from a search result.
// - Clef has no output cap and no reasoning setting.

import { TARGET_STATUSES, type TargetStatus } from "../../domain/case/statuses";
import { CLEF, type DecisionRequest } from "../decision";

// The Clef answer id of each target status, in Core's order.
export const CASE_STATUS_ANSWER_IDS: Readonly<Record<TargetStatus, string>> = {
  Quotation: "Quotation",
  Cancelled: "Cancelled",
  Declined: "Declined",
  Draft: "Draft",
  Lapsed: "Lapsed",
  "More Info": "More_Info",
  NTU: "NTU",
  "On Cover": "On_Cover",
  Pending: "Pending",
  "User Saved": "User_Saved",
};

// No prototype, so an id such as "__proto__" or "toString" finds no label.
const LABEL_OF_ID: Readonly<Record<string, TargetStatus>> = Object.assign(
  Object.create(null) as Record<string, TargetStatus>,
  Object.fromEntries(TARGET_STATUSES.map((label) => [CASE_STATUS_ANSWER_IDS[label], label])),
);

// The label of an answer id, or undefined for any other text.
export function statusOfAnswerId(id: string): TargetStatus | undefined {
  return LABEL_OF_ID[id];
}

export const CASE_STATUS_INSTRUCTIONS =
  "The state is a request that an underwriter typed about one insurance case. Which case status does the request ask to set?";

// Extra words for a label that a request can name in another way. Nic showed on 2026-11-26 that the admin screens
// show Pending as "Pending / Invited".
const EXTRA: Partial<Record<TargetStatus, string>> = {
  Pending: " The admin screens show it as Invited.",
  NTU: " NTU means not taken up.",
};

// The description of each answer id: the label as Core writes it, and any extra words.
function answers(): Record<string, string> {
  return Object.fromEntries(TARGET_STATUSES.map((label) => [CASE_STATUS_ANSWER_IDS[label], `The status "${label}".${EXTRA[label] ?? ""}`]));
}

// The Clef decision for one request text.
export function caseStatusDecision(request: string): DecisionRequest {
  return { model: CLEF, state: request, instructions: CASE_STATUS_INSTRUCTIONS, answers: answers() };
}
