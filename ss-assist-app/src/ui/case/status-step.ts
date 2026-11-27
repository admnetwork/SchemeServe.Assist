import type { ApiClient } from "../../client/api";
import { getCaseHistory, getCaseRecord, getReferrals } from "../../client/cases";
import { setStatus, type SetStatusResult } from "../../client/quote";
import { referralReasons, type ParsedReferrals, type ReferralReasons } from "../../domain/case/referrals";
import {
  compareStatus,
  NOT_SENT_KINDS,
  type StatusChange,
  type StatusReadBack,
  type StatusReply,
  type StatusResult,
} from "../../domain/case/status-read-back";
import type { EnvironmentName } from "../../domain/environments";
import { isReferred, recordText } from "../../domain/rule-test/case";
import type { StepOutcome } from "../useConfirm";

// The step of a status change. Spec: docs/specs/doing/slice-4-case-status.md, "The loop", Apply. Plan Task 10.
// The step runner in useConfirm calls it after the person's Confirm, and only then.
// 1. Send POST /quote/{id}:setstatus once, with the status only (setStatus).
// 2. After every call that was sent, read the record and the history again. A call that was not sent needs no read.
// 3. compareStatus gives done, held, failed, or unknown. A 200 alone is never done.
// 4. On held, read the referrals of the record again.
// The values stay in memory. Nothing here writes to browser storage.

export const STATUS_TEXT = {
  done: (landed: string) => `The record read again has the status ${landed}.`,
  held: (landed: string, target: string) => `SchemeServe accepted the change, but the record read again has the status ${landed}, not ${target}.`,
  newRecords: (ids: readonly number[]) =>
    ids.length === 1 ? `The history read again has a new record: ${ids[0]}.` : `The history read again has new records: ${ids.join(", ")}.`,
  // The conversation line after a run, from artboard C06 for done.
  replyDone: (landed: string) => `Done. I read the record again and it is at ${landed}. I cannot see which documents went out, so check the case screen.`,
  replyHeld: (landed: string, target: string) =>
    `SchemeServe accepted the change, but the record read again is at ${landed}, not ${target}. The result shows what Assist read again.`,
  // The Confirm box, from artboards C04 and C05. Core runs the rules and sends documents and emails to the scheme's own
  // recipients, because it does not read sendAllEmailsTo (QA/BLL/CaseRecordCreationService.cs:2449-2496, R11).
  confirmLead: "Writes 1 change to",
  confirmRules: "Then the platform runs the rules at the new status. Documents and emails go out unless the rules refer or decline the case.",
  confirmDev: "They go to the scheme's own recipients.",
  confirmReal: (environment: EnvironmentName) => `On ${environment} these emails are real: they go to the scheme's own recipients, not to a test inbox.`,
} as const;

// The text of the Confirm box after the environment tag. Labs and beta add the full warning of C05.
export function confirmTail(environment: EnvironmentName): string {
  const last = environment === "labs" || environment === "beta" ? STATUS_TEXT.confirmReal(environment) : STATUS_TEXT.confirmDev;
  return `. ${STATUS_TEXT.confirmRules} ${last}`;
}

// What a status run read, for the result view. In memory only.
// after is null when Assist could not read the record again. referrals is present only for a held result.
export type StatusRunDetail = {
  result: StatusResult;
  target: string;
  before: { status: string; referred: boolean };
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
  // The referred flag of the record before the change, for the result view.
  referredBefore: boolean;
  // False when Assist did not read the history before the change. A new record then cannot be told apart.
  historyBefore: boolean;
  onDetail: (detail: StatusRunDetail) => void;
};

const NOT_SENT: ReadonlySet<string> = new Set(NOT_SENT_KINDS);

function replyOf(result: SetStatusResult): StatusReply {
  if (result.ok) return { ok: true };
  const status = "status" in result ? result.status : undefined;
  return status === undefined ? { ok: false, kind: result.kind } : { ok: false, kind: result.kind, status };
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

function outcomeOf(result: StatusResult, target: string, newRecords: readonly number[]): StepOutcome {
  const sideEffect = newRecords.length > 0 ? `\n${STATUS_TEXT.newRecords(newRecords)}` : "";
  switch (result.kind) {
    case "done":
      return { state: "done", message: `${STATUS_TEXT.done(result.landed)}${sideEffect}`, check: "matches" };
    case "held":
      return { state: "held", message: `${STATUS_TEXT.held(result.landed, target)}${sideEffect}`, check: "differs" };
    case "failed":
      return { state: "failed", message: result.reason };
    case "unknown":
      // Unknown stops the run, as in slice 2. The case must be read again before a new change.
      return { state: "outcome unknown", message: result.reason, loadAgain: true };
  }
}

// It never throws. A throw of the write is a reply with no clear answer, so the read decides nothing and the
// result is unknown.
export async function statusStep({ api, caseId, change, referredBefore, historyBefore, onDetail }: StatusStepInput): Promise<StepOutcome> {
  let reply: StatusReply;
  try {
    reply = replyOf(await setStatus(api, change.caseRecordId, change.target));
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
    before: { status: change.before, referred: referredBefore },
    after: read.after,
    newRecords: historyBefore ? newRecords : null,
  };
  if (result.kind === "held") detail.referrals = await readReferrals(api, change.caseRecordId, result.referred);
  onDetail(detail);
  return outcomeOf(result, change.target, newRecords);
}
