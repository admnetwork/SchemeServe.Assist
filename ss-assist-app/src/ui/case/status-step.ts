import type { ApiClient } from "../../client/api";
import { getCaseHistory, getCaseRecord, getReferrals } from "../../client/cases";
import { proceed, setOnCover, setStatus, type SetStatusResult } from "../../client/quote";
import { referralReasons, type ParsedReferrals, type ReferralReasons } from "../../domain/case/referrals";
import {
  compareStatus,
  NOT_SENT_KINDS,
  type StatusChange,
  type StatusReadBack,
  type StatusReply,
  type StatusResult,
} from "../../domain/case/status-read-back";
import { hasLaterQuote, statusAccess, type AccessRecord, type StatusRoute } from "../../domain/case/status-access";
import type { EnvironmentName } from "../../domain/environments";
import { isReferred, recordText } from "../../domain/rule-test/case";
import { emailWarning } from "../parts/ConfirmBox";
import type { StepOutcome } from "../../jobs/useConfirm";

// The step of a status change. Spec: docs/specs/done/slice-4-case-status.md, "The loop", Apply. Plan Task 10.
// The step runner in useConfirm calls it after the person's Confirm, and only then.
// 0. Read the record again. When it changed after the pick, or the read fails, send nothing.
// 1. Send the change once, by the route of statusAccess. A refusal never goes to another route.
// 2. After every call that was sent, read the record and the history again. A call that was not sent needs no read.
// 3. compareStatus gives done, held, failed, or unknown. A 200 alone is never done.
// 4. On held, read the referrals of the record again.
// The values stay in memory. Nothing here writes to browser storage.

export const STATUS_TEXT = {
  changed: (before: string, now: string) => `Assist did not send the change. The case was at ${before} when you picked the status, and it is at ${now} now.`,
  referredChanged: (referred: boolean) => `Assist did not send the change. The record is ${referred ? "referred now" : "not referred any more"}, and it was ${referred ? "not referred" : "referred"} when you picked the status.`,
  notRead: "Assist did not send the change, because it could not read the case again before the write.",
  notAllowed: (reason: string) => `Assist did not send the change. ${reason}`,
  done: (landed: string) => `The record read again has the status ${landed}.`,
  held: (landed: string, target: string) => `SchemeServe accepted the change, but the record read again has the status ${landed}, not ${target}.`,
  newRecords: (ids: readonly number[]) =>
    ids.length === 1 ? `The history read again has a new record: ${ids[0]}.` : `The history read again has new records: ${ids.join(", ")}.`,
  // The conversation line after a run, from artboard C06 for done.
  replyDone: (landed: string) => `Done. I read the record again and it is at ${landed}. I cannot see which documents went out, so check the case screen.`,
  replyHeld: (landed: string, target: string) =>
    `SchemeServe accepted the change, but the record read again is at ${landed}, not ${target}. The result shows what Assist read again.`,
  // Core's message after the status sentence (core-message.ts). The outcome still comes from the read.
  said: (message: string) => `SchemeServe said: ${message}`,
  // The Confirm box, from artboards C04 and C05, with two text differences that design/README.md records. Core calls
  // SetStatusNoDocumentsIfReferredOrDeclined (CaseRecordCreationService.cs:2481), whose source is not in Core, so the
  // text says "may not" (reading REFERRED_OR_DECLINED_SENDS). Emails marked (Even if Referred) still send (Nic,
  // 2026-11-27). Core sends to the scheme's own recipients, because it does not read sendAllEmailsTo
  // (CaseRecordCreationService.cs:2449-2496, R11).
  confirmLead: "Writes 1 change to",
  confirmRules:
    "Then the platform runs the rules at the new status. Documents and emails may not go out while the record is referred or declined, except emails marked (Even if Referred).",
  confirmDev: "Documents and emails go to the scheme's own recipients.",
} as const;

// The text of the Confirm box after the environment tag. On labs, beta, and live, ConfirmBox adds the email warning of C05
// (emailWarning), so this text stops after the rules sentence.
export function confirmTail(environment: EnvironmentName): string {
  return emailWarning(environment) === null ? `. ${STATUS_TEXT.confirmRules} ${STATUS_TEXT.confirmDev}` : `. ${STATUS_TEXT.confirmRules}`;
}

// What a status run read, for the result view. In memory only.
// after is null when Assist could not read the record again. referrals is present only for a held result.
// sent is false when the client refused the call before the send. Assist then read nothing again.
// before.readAt is the time of the case open that the proposal came from, or null when it is not known.
export type StatusRunDetail = {
  result: StatusResult;
  target: string;
  sent: boolean;
  before: { status: string; referred: boolean; readAt: string | null };
  after: { status: string; referred: boolean; readAt: string; records: number } | null;
  // The records of the history after the change that were not in it before. Null when Assist did not read the
  // history before the change, because every record would then look new.
  newRecords: number[] | null;
  referrals?: { ok: true; parsed: ParsedReferrals; reasons: ReferralReasons } | { ok: false };
};

export type StatusStepInput = {
  api: ApiClient;
  caseId: number;
  // The change that the person confirmed. before and recordIdsBefore come from the reads before the change.
  change: StatusChange;
  // The access group of the session, and whether the case has a later quote. They give the route.
  accessGroup: string | undefined;
  laterQuote: boolean;
  // The referred flag of the record before the change, and the time of that read, for the result view.
  referredBefore: boolean;
  readAtBefore?: string | null;
  // False when Assist did not read the history before the change. A new record then cannot be told apart.
  historyBefore: boolean;
  onDetail: (detail: StatusRunDetail) => void;
  // The record changed after the pick, so nothing went out.
  onChanged: () => void;
};

const NOT_SENT: ReadonlySet<string> = new Set(NOT_SENT_KINDS);

function replyOf(result: SetStatusResult): StatusReply {
  if (result.ok) return { ok: true };
  const status = "status" in result ? result.status : undefined;
  return status === undefined ? { ok: false, kind: result.kind } : { ok: false, kind: result.kind, status };
}

// Core's message of an error status, when setStatus read one.
function messageOf(result: SetStatusResult): string | null {
  return !result.ok && "message" in result ? result.message : null;
}

type ReadAgain = { readBack: StatusReadBack; after: StatusRunDetail["after"] };

// Read the record and the history again. A read that fails, or a record with no status text, is no read.
async function readAgain(api: ApiClient, caseId: number, caseRecordId: number): Promise<ReadAgain> {
  try {
    const [recordRead, historyRead] = await Promise.all([getCaseRecord(api, caseRecordId), getCaseHistory(api, caseId)]);
    if (!recordRead.ok || !historyRead.ok || !historyRead.data.page) return { readBack: { ok: false }, after: null };
    const { record } = recordRead.data;
    const status = recordText(record, "Status");
    if (status === null) return { readBack: { ok: false }, after: null };
    const referred = isReferred(record);
    const recordIds = historyRead.data.page.items.map((row) => row.caseRecordId);
    return {
      readBack: { ok: true, record: { caseRecordId: record.caseRecordId, status, referred }, recordIds },
      after: { status, referred, readAt: new Date().toISOString(), records: recordIds.length },
    };
  } catch {
    return { readBack: { ok: false }, after: null };
  }
}

async function readReferrals(api: ApiClient, caseRecordId: number, referred: boolean): Promise<NonNullable<StatusRunDetail["referrals"]>> {
  try {
    const read = await getReferrals(api, caseRecordId);
    return read.ok ? { ok: true, parsed: read.data, reasons: referralReasons(read.data, referred) } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function outcomeOf(result: StatusResult, target: string, newRecords: readonly number[], said: string | null): StepOutcome {
  const sideEffect = newRecords.length > 0 ? `\n${STATUS_TEXT.newRecords(newRecords)}` : "";
  const message = said === null ? "" : `\n${STATUS_TEXT.said(said)}`;
  switch (result.kind) {
    case "done":
      return { state: "done", message: `${STATUS_TEXT.done(result.landed)}${sideEffect}`, check: "matches" };
    case "held":
      return { state: "held", message: `${STATUS_TEXT.held(result.landed, target)}${sideEffect}`, check: "differs" };
    case "failed":
      return { state: "failed", message: `${result.reason}${message}` };
    case "unknown":
      // Unknown stops the run, as in slice 2. The case must be read again before a new change.
      return { state: "outcome unknown", message: `${result.reason}${message}`, loadAgain: true };
  }
}

function send(api: ApiClient, route: StatusRoute, { caseRecordId, target }: StatusChange): Promise<SetStatusResult> {
  if (route === "setoncover") return setOnCover(api, caseRecordId);
  return route === "proceed" ? proceed(api, caseRecordId) : setStatus(api, caseRecordId, target);
}

// The record directly before the send. Only :setoncover looks at the later records. Null when a read fails.
async function readNow(api: ApiClient, caseId: number, caseRecordId: number, route: StatusRoute): Promise<AccessRecord | null> {
  try {
    const [recordRead, historyRead] = await Promise.all([getCaseRecord(api, caseRecordId), route === "setoncover" ? getCaseHistory(api, caseId) : null]);
    if (!recordRead.ok || (historyRead && (!historyRead.ok || !historyRead.data.page))) return null;
    const { record } = recordRead.data;
    const status = recordText(record, "Status");
    const rows = historyRead?.ok ? (historyRead.data.page?.items ?? []) : [];
    return status === null ? null : { status, referred: isReferred(record), laterQuote: hasLaterQuote(caseRecordId, rows) };
  } catch {
    return null;
  }
}

// It never throws. A throw of the write is a reply with no clear answer, so the read decides nothing and the
// result is unknown.
export async function statusStep({ api, caseId, change, accessGroup, laterQuote, referredBefore, readAtBefore = null, historyBefore, onDetail, onChanged }: StatusStepInput): Promise<StepOutcome> {
  // The proposal has no step for a status that the user cannot set.
  const access = statusAccess(accessGroup, { status: change.before || null, referred: referredBefore, laterQuote }, change.target);
  if (!access.ok) return { state: "failed", message: STATUS_TEXT.notAllowed(access.reason) };
  const now = await readNow(api, caseId, change.caseRecordId, access.route);
  if (now === null) return { state: "failed", message: STATUS_TEXT.notRead };
  if (now.status !== change.before || now.referred !== referredBefore) {
    onChanged();
    return { state: "failed", message: now.status === change.before ? STATUS_TEXT.referredChanged(now.referred) : STATUS_TEXT.changed(change.before, String(now.status)) };
  }
  const accessNow = statusAccess(accessGroup, now, change.target);
  if (!accessNow.ok) return { state: "failed", message: STATUS_TEXT.notAllowed(accessNow.reason) };
  let reply: StatusReply;
  let said: string | null = null;
  try {
    const written = await send(api, access.route, change);
    reply = replyOf(written);
    said = messageOf(written);
  } catch {
    reply = { ok: false, kind: "thrown" };
  }
  const sent = reply.ok || !NOT_SENT.has(reply.kind);
  const read: ReadAgain = sent ? await readAgain(api, caseId, change.caseRecordId) : { readBack: { ok: false }, after: null };
  const result = compareStatus(change, reply, read.readBack);
  // Without the history before the change, every record would look new. Assist then lists none.
  const landed = result.kind === "done" || result.kind === "held";
  const newRecords = landed && historyBefore ? result.newRecordIds : [];
  const detail: StatusRunDetail = {
    result,
    target: change.target,
    sent,
    before: { status: change.before, referred: referredBefore, readAt: readAtBefore },
    after: read.after,
    newRecords: historyBefore ? newRecords : null,
  };
  if (result.kind === "held") detail.referrals = await readReferrals(api, change.caseRecordId, result.referred);
  onDetail(detail);
  return outcomeOf(result, change.target, newRecords, said);
}
