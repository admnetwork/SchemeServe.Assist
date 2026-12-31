import type { ApiClient } from "../../client/api";
import { getAnswers, getReferrals } from "../../client/cases";
import { getClientDetail } from "../../client/clients";
import { createAdjustment, createQuote, createRenewal, type CreateQuoteResult, type NewAdjustment, type NewQuote, type NewRenewal } from "../../client/quote";
import { referralReasons, type ParsedReferrals, type ReferralReasons } from "../../domain/case/referrals";
import type { ReadBackRow } from "../../domain/proposal";
import { ADJUSTMENT_TEXT, compareClient, comparedAnswers, compareQuote, QUOTE_TEXT, RENEWAL_TEXT, type QuoteReadBack, type QuoteResult, type QuoteSendReply } from "../../domain/quote/quote-read-back";
import type { QuoteAnswer } from "../../domain/quote/quote-answers";
import type { ProposedClientField, ProposedClientResult } from "../../domain/quote/proposed-client";
import type { StepOutcome } from "../useConfirm";

// The step of a new business quote. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The loop", Write.
// Plan Task 14. The step runner in useConfirm calls it after the person's Confirm, and only then.
// 1. Send POST /quote/ once (createQuote). It is never sent again.
// 2. With a record in the reply, read the answers of the new record. On held, read its referrals too.
// 3. compareQuote gives done, held, failed, or unknown. A 200 alone is never done. The read-back compares the draft
//    answers only: a default that a rule writes comes back changed, so it is not a difference.
// Slice 5 Task 16: the same step makes an adjustment with POST /quote/adjustment (createAdjustment). The read-back then
// compares only the answers that change.
// Slice 5 Task 17: the same step makes a renewal with POST /quote/renewal (createRenewal), as for an adjustment.
// The values stay in memory. Nothing here writes to browser storage or a log.

export const QUOTE_STEP_TEXT = {
  made: (caseId: number, caseRecordId: number, status: string) => `Case ${caseId}, record ${caseRecordId}, at ${status}.`,
  referred: "The rules referred the quote.",
  declined: "The record is Declined.",
  matches: (count: number, of = "draft") => `Read-back: the record holds the ${count} ${count === 1 ? "answer" : "answers"} of the ${of} with the same values.`,
  differs: (count: number, of: number, what = "draft") =>
    `Read-back: ${count} of the ${of} ${of === 1 ? "answer" : "answers"} of the ${what} ${count === 1 ? "differs" : "differ"} in the record.`,
  notRead: "Assist could not read the answers of the new record again.",
  said: (message: string) => `SchemeServe said: ${message}`,
} as const;

// What a quote run read, for the result view. In memory only.
export type QuoteRunDetail = {
  result: QuoteResult;
  // The count of the draft answers that the read-back compared.
  compared: number;
  referrals?: { ok: true; parsed: ParsedReferrals; reasons: ReferralReasons } | { ok: false };
  // The read-back of the client that the quote created (slice 5 Task 20): the fields that differ from the proposed
  // client, or ok false when Assist could not read the client. Absent when the quote created no client.
  client?: { ok: true; differences: ProposedClientField[] } | { ok: false };
};

// The write of the step: a new business quote, or an adjustment or a renewal of an open case.
export type QuoteWriteRequest =
  | { kind: "quote"; request: NewQuote }
  | { kind: "adjustment"; request: NewAdjustment }
  | { kind: "renewal"; request: NewRenewal };

function send(api: ApiClient, write: QuoteWriteRequest): Promise<CreateQuoteResult> {
  switch (write.kind) {
    case "adjustment":
      return createAdjustment(api, write.request);
    case "renewal":
      return createRenewal(api, write.request);
    case "quote":
      return createQuote(api, write.request);
  }
}

const RESULT_TEXT = { quote: QUOTE_TEXT, adjustment: ADJUSTMENT_TEXT, renewal: RENEWAL_TEXT } as const;

export type QuoteStepInput = {
  api: ApiClient;
  write: QuoteWriteRequest;
  // The body answers that the draft gives. The read-back compares only these.
  sent: readonly QuoteAnswer[];
  // The local date as yyyy-MM-dd, for a date token.
  today: string;
  // The client that the platform creates from the answers, for a new business quote with no client picked. After a
  // done or held quote, Assist reads the client of the new record and compares it. It does not change the outcome.
  newClient?: ProposedClientResult;
  onDetail: (detail: QuoteRunDetail) => void;
};

function replyOf(result: CreateQuoteResult): QuoteSendReply {
  if (result.ok) return { ok: true, data: result.data };
  const reply: { ok: false; kind: string; status?: number; message?: string } = { ok: false, kind: result.kind };
  if ("status" in result && result.status !== undefined) reply.status = result.status;
  if ("message" in result) reply.message = result.message;
  return reply;
}

async function readAnswers(api: ApiClient, caseRecordId: number): Promise<QuoteReadBack> {
  try {
    const read = await getAnswers(api, caseRecordId);
    return read.ok ? { ok: true, answers: read.data.answers } : { ok: false };
  } catch {
    return { ok: false };
  }
}

async function readReferrals(api: ApiClient, caseRecordId: number, referred: boolean): Promise<NonNullable<QuoteRunDetail["referrals"]>> {
  try {
    const read = await getReferrals(api, caseRecordId);
    return read.ok ? { ok: true, parsed: read.data, reasons: referralReasons(read.data, referred) } : { ok: false };
  } catch {
    return { ok: false };
  }
}

async function readClient(api: ApiClient, clientId: number, proposed: ProposedClientResult): Promise<NonNullable<QuoteRunDetail["client"]>> {
  try {
    const read = await getClientDetail(api, clientId);
    return read.ok ? { ok: true, differences: compareClient(proposed, read.data) } : { ok: false };
  } catch {
    return { ok: false };
  }
}

// Each compared answer, the matches too (Q11 of slice 19). Empty when Assist did not read the answers of the record.
function readBackRows(readBack: QuoteReadBack | null, sent: readonly QuoteAnswer[], today: string): ReadBackRow[] {
  if (readBack === null || !readBack.ok) return [];
  return comparedAnswers(sent, readBack.answers, today).map((answer) => ({ field: answer.questionName, intended: answer.sent, readBack: answer.stored, matches: answer.matches }));
}

// The line of the read-back. differences is null when Assist could not read the answers of the record.
export function readBackText(differences: readonly unknown[] | null, compared: number, what: "draft" | "change"): string {
  if (differences === null) return QUOTE_STEP_TEXT.notRead;
  return differences.length === 0 ? QUOTE_STEP_TEXT.matches(compared, what) : QUOTE_STEP_TEXT.differs(differences.length, compared, what);
}

function outcomeOf(result: QuoteResult, compared: number, what: "draft" | "change", rows: ReadBackRow[]): StepOutcome {
  switch (result.kind) {
    case "done":
    case "held": {
      const { record, differences } = result;
      const lines = [QUOTE_STEP_TEXT.made(record.caseId, record.caseRecordId, record.recordStatus)];
      if (record.referred) lines.push(QUOTE_STEP_TEXT.referred);
      if (record.recordStatus === "Declined") lines.push(QUOTE_STEP_TEXT.declined);
      lines.push(readBackText(differences, compared, what));
      const outcome: StepOutcome = { state: result.kind, message: lines.join("\n"), readBack: rows };
      if (differences !== null) outcome.check = differences.length === 0 ? "matches" : "differs";
      return outcome;
    }
    case "failed": {
      const lines = [result.reason];
      if (result.message !== undefined) lines.push(QUOTE_STEP_TEXT.said(result.message));
      return { state: "failed", message: lines.join("\n") };
    }
    case "unknown":
      return { state: "outcome unknown", message: result.reason };
  }
}

// It never throws. A throw of the write is a reply with no clear answer, so the result is unknown.
export async function quoteStep({ api, write, sent, today, newClient, onDetail }: QuoteStepInput): Promise<StepOutcome> {
  let reply: QuoteSendReply;
  try {
    reply = replyOf(await send(api, write));
  } catch {
    reply = { ok: false, kind: "thrown" };
  }
  const record = reply.ok && reply.data.validationErrors.length === 0 ? reply.data.caseRecord : null;
  const readBack = record === null ? null : await readAnswers(api, record.caseRecordId);
  const result = compareQuote(reply, readBack, sent, today, RESULT_TEXT[write.kind]);
  const detail: QuoteRunDetail = { result, compared: sent.length };
  if (result.kind === "held") detail.referrals = await readReferrals(api, result.record.caseRecordId, result.record.referred);
  if ((result.kind === "done" || result.kind === "held") && write.kind === "quote" && newClient !== undefined) {
    detail.client = await readClient(api, result.record.clientId, newClient);
  }
  onDetail(detail);
  return outcomeOf(result, sent.length, write.kind === "quote" ? "draft" : "change", readBackRows(readBack, sent, today));
}
