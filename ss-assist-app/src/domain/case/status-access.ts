import type { TargetStatus } from "./statuses";

// The status that the signed-in user can set, and by which route (slice 13 Task 17). The picker, the chat, a typed request,
// the proposal, and the write step all use statusAccess. It decides only what Assist shows and sends. Core stays the guard.
// Core 8274e3ec7, SchemeServe.QuoteApi/Controllers/QuoteController.cs, and the same groups in BaseApi/PermissionsJson:
// - :setstatus (:198) is for Administrators and above.
// - :setoncover (:176) is for each group above Clients. CanGoOnCover (BLL/CaseRecordCreationService.cs:2522) then checks the case.
// - :proceed (:156) is for each group from Clients. It sets Pending.

export type StatusRoute = "setstatus" | "setoncover" | "proceed";

// laterQuote: see hasLaterQuote.
export type AccessRecord = Readonly<{ status: string | null; referred: boolean; laterQuote: boolean }>;

// schemeServeDecides is true when Core has checks that Assist cannot see, such as the scheme settings and the payments.
// cause "group": no case changes the answer. cause "record": the record shows why not.
export type StatusAccess =
  | { ok: true; route: StatusRoute; schemeServeDecides: boolean }
  | { ok: false; cause: "group" | "record"; reason: string };

// AccessGroups, SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:13-26. System is not a person, so it is not here.
const LEVELS: ReadonlyMap<string, number> = new Map([
  ["AdmSuperUsers", 128],
  ["Administrators", 64],
  ["Underwriters", 32],
  ["PowerUsers", 16],
  ["Users", 8],
  ["AgentAdministrators", 4],
  ["AgentPowerUsers", 2],
  ["Clients", 1],
  ["Guests", 0],
]);
const ADMINISTRATORS = 64;
const AGENT_POWER_USERS = 2;
const CLIENTS = 1;

// CanGoOnCover, CaseRecordCreationService.cs:2531-2536.
const TO_COVER: readonly (string | null)[] = ["Quotation", "Pending", "User Saved"];
// A rule of Assist, and not of Core. Core shows no check of the present status at :proceed, so Assist takes the safe side.
// Nic can change this list (the plan of slice 13, Task 17).
const TO_PENDING: readonly (string | null)[] = ["Draft", "Quotation", "User Saved", "More Info"];

export const ACCESS_TEXT = {
  unknownGroup: "Assist does not know your access group, so it cannot set a status.",
  group: (status: TargetStatus, who: string) => `Your access group cannot set the status ${status}. ${who} can.`,
  notToCover: "Only a case at Quotation, Pending, or User Saved can go on cover. An administrator can set it from another status.",
  referred: "The record is referred, so you cannot put it on cover. An administrator can.",
  laterQuote: "The case has a later quote, so you cannot put this record on cover. An administrator can.",
  notToPending: (status: string) => `This case is ${status}. An administrator can change it.`,
  pendingNow: "This case is Pending already.",
  noStatus: "Assist cannot read the status of this case. An administrator can change it.",
} as const;

// The level of the claim, or undefined when it has a name that Assist does not know. The split is that of the Worker's
// access check (src/worker/access.ts). Core reads a list of names as flags, so the highest name decides.
function levelOf(accessGroup: string | undefined): number | undefined {
  const levels = (accessGroup ?? "").split(/[,\s|]+/).filter(Boolean).map((name) => LEVELS.get(name));
  return levels.length === 0 || levels.includes(undefined) ? undefined : Math.max(...(levels as number[]));
}

const no = (cause: "group" | "record", reason: string): StatusAccess => ({ ok: false, cause, reason });

function coverStop({ status, referred, laterQuote }: AccessRecord): string | undefined {
  if (!TO_COVER.includes(status)) return ACCESS_TEXT.notToCover;
  if (referred) return ACCESS_TEXT.referred;
  return laterQuote ? ACCESS_TEXT.laterQuote : undefined;
}

function pendingStop({ status }: AccessRecord): string | undefined {
  if (TO_PENDING.includes(status)) return undefined;
  if (status === null) return ACCESS_TEXT.noStatus;
  return status === "Pending" ? ACCESS_TEXT.pendingNow : ACCESS_TEXT.notToPending(status);
}

// record is null while no case is read. The answer is then about the group only.
export function statusAccess(accessGroup: string | undefined, record: AccessRecord | null, target: TargetStatus): StatusAccess {
  const level = levelOf(accessGroup);
  if (level === undefined) return no("group", ACCESS_TEXT.unknownGroup);
  if (level >= ADMINISTRATORS) return { ok: true, route: "setstatus", schemeServeDecides: false };
  if (target === "On Cover") {
    if (level < AGENT_POWER_USERS) return no("group", ACCESS_TEXT.group(target, "An agent user or an administrator"));
    const stop = record ? coverStop(record) : undefined;
    return stop === undefined ? { ok: true, route: "setoncover", schemeServeDecides: true } : no("record", stop);
  }
  if (target !== "Pending" || level < CLIENTS) return no("group", ACCESS_TEXT.group(target, "An administrator"));
  const stop = record ? pendingStop(record) : undefined;
  return stop === undefined ? { ok: true, route: "proceed", schemeServeDecides: false } : no("record", stop);
}

// True when the last record of the case is later than this one, and it is past Quotation (CaseRecordCreationService.cs:2543).
// A row with no status text proves nothing.
export function hasLaterQuote(caseRecordId: number, rows: readonly Readonly<{ caseRecordId: number; status: string | null }>[]): boolean {
  const last = rows.reduce<(typeof rows)[number] | undefined>((max, row) => (max && max.caseRecordId > row.caseRecordId ? max : row), undefined);
  return last !== undefined && last.caseRecordId > caseRecordId && last.status !== null && last.status !== "Quotation";
}
