import type { ApiFailureKind } from "../../client/api";
import { failureReason } from "../text";

// The words of the read of a case record list. The list of the scheme and the search by client use them.

export const CASE_LIST_TEXT = {
  sourceName: "Case records of the scheme",
  failed: "Assist could not read the case records of this scheme.",
  reversedDates: "The From date is after the To date.",
  moreFailed: "Assist could not read the next page of case records.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

// The reason of a failed read of the list. Core gives 403 for the whole list when the user may not read one item
// (BaseApi/Controllers/CrudController.cs:116-127). So the text says "may".
export function caseListFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: a record of the list may belong to another site.`;
  return failureReason(base, kind, status);
}
