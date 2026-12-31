import { ADD_INSURER_AVAILABLE } from "../../domain/change/add-insurer-available";
import type { NotSchemeEditReason } from "../../domain/change/one-change";

// Task T3b. A typed request that is not a scheme edit, such as "Add a submission". The scheme-edit task gives the op
// "not-scheme-edit" with a reason from a closed list. Assist makes no proposal. The text is fixed: no model text goes
// into it.

export const NOT_SCHEME_EDIT_TEXT = {
  submission:
    "This is a request about a broker submission, not a change to the question set. Assist made no proposal and opened the submission drop. Drop the submission there, or paste its text.",
  noScheme: "This is a request about a broker submission, not a change to the question set. Assist made no proposal. Open a scheme first, then use Add a submission.",
  quote:
    "This is a request for a quote, not a change to the question set. Assist made no proposal. Use Add a submission to start a quote from a submission or from the manual form.",
  case: "This is a request about a case, not a change to the question set. Assist made no proposal. Use Open or find to open the case, then ask for the change in the case view.",
  other:
    `Assist cannot do this request. Assist made no proposal. Ask for a change to a page, a question, an option, ${ADD_INSURER_AVAILABLE ? "the insurers of the scheme, " : ""}or the insurer of a risk group.`,
} as const;

// What Assist does for a reason:
// - open-drop: show the submission drop, as the "Add a submission" button of the subject bar does, and say the text.
// - say: show the view from before the request, and say the text. No proposal shows.
export type NotSchemeEditRoute = { kind: "open-drop"; text: string } | { kind: "say"; text: string };

export function notSchemeEditRoute(reason: NotSchemeEditReason, schemeOpen: boolean): NotSchemeEditRoute {
  if (reason === "submission") return schemeOpen ? { kind: "open-drop", text: NOT_SCHEME_EDIT_TEXT.submission } : { kind: "say", text: NOT_SCHEME_EDIT_TEXT.noScheme };
  return { kind: "say", text: NOT_SCHEME_EDIT_TEXT[reason] };
}
