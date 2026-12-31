import { ACCESS_TEXT, statusAccess, type AccessRecord } from "../../domain/case/status-access";
import type { TargetStatus } from "../../domain/case/statuses";

// The order of the statuses in the picker, artboard C03. Error and Imminent can be read but never set, so they are not here.
export const PICKER_ORDER: readonly TargetStatus[] = [
  "Quotation",
  "User Saved",
  "Pending",
  "More Info",
  "On Cover",
  "Draft",
  "Declined",
  "NTU",
  "Lapsed",
  "Cancelled",
];

// The statuses that the access group of the user can set. stop is the reason of a status that the record does not permit.
// hidden is true when the group cannot set each status. unknownGroup is true when Assist does not know the group.
export function statusChoices(record: AccessRecord, accessGroup: string | undefined): { choices: { status: TargetStatus; stop?: string }[]; hidden: boolean; unknownGroup: boolean } {
  const all = PICKER_ORDER.map((status) => ({ status, access: statusAccess(accessGroup, record, status) }));
  const choices: { status: TargetStatus; stop?: string }[] = all.flatMap(({ status, access }) => (access.ok ? [{ status }] : access.cause === "record" ? [{ status, stop: access.reason }] : []));
  return { choices, hidden: choices.length < all.length, unknownGroup: all.some(({ access }) => !access.ok && access.reason === ACCESS_TEXT.unknownGroup) };
}
