import { COVER_KEYS, ID_KEYS, type RequestIssue } from "../../domain/quote/quote-request";

// The rows of the issues of a quote request (slice 5 Task 22). Each issue blocks Confirm until the person leaves it out.
// A left-out issue shows as one line with Undo, as a fact marked as not needed does. The texts hold answer names only.
export const REQUEST_ISSUE_TEXT = {
  heading: "Issues of the quote request",
  leaveOut: "Leave out",
  undo: "Undo",
  leftOut: "left out",
  unknownName: (name: string) => `${name}: the published question set has no question or column of this name. Leave out removes the answer from the body.`,
  coverDate: (key: string) => `${key}: Assist cannot read this date. Use yyyy-MM-dd, or yyyy-MM-ddT00:00:00. Leave out sends no ${key}.`,
  sameCell: (plain: string, hash: string) => `${plain} and ${hash} are the same cell. Leave out sends ${hash} only.`,
  // Quote request plan Task 25.
  renewalDate: (key: string) => `${key}: a renewal has no date. SchemeServe starts the renewal on the renewal date of the case. Leave out sends no ${key}.`,
  expiryOrder: (expiry: string, from: string) =>
    `ExpiryDate: ${expiry} is on or before ${from}. SchemeServe writes the expiry date with no check. Leave out sends no ExpiryDate.`,
  unusedId: (key: string, purpose: string) => `${key}: not used for ${purpose}. The case keeps its own. Leave out sends no ${key}.`,
} as const;

// The name of an issue, for its row label and its left-out line.
export function issueName(issue: RequestIssue): string {
  if (issue.kind === "unknown-name") return issue.name;
  if (issue.kind === "cover-date" || issue.kind === "renewal-date") return COVER_KEYS[issue.field];
  if (issue.kind === "unused-id") return ID_KEYS[issue.field];
  if (issue.kind === "expiry-order") return COVER_KEYS.expiryDate;
  return `${issue.names[0]} and ${issue.names[1]}`;
}

export function issueText(issue: RequestIssue): string {
  if (issue.kind === "unknown-name") return REQUEST_ISSUE_TEXT.unknownName(issue.name);
  if (issue.kind === "cover-date") return REQUEST_ISSUE_TEXT.coverDate(COVER_KEYS[issue.field]);
  if (issue.kind === "renewal-date") return REQUEST_ISSUE_TEXT.renewalDate(COVER_KEYS[issue.field]);
  if (issue.kind === "expiry-order") return REQUEST_ISSUE_TEXT.expiryOrder(issue.expiry, issue.from);
  if (issue.kind === "unused-id") return REQUEST_ISSUE_TEXT.unusedId(ID_KEYS[issue.field], issue.purpose === "renewal" ? "a renewal" : "an adjustment");
  return REQUEST_ISSUE_TEXT.sameCell(issue.names[0], issue.names[1]);
}
