import { parseCaseRecordReply, type CaseRecordReply } from "../case/record-reply";
import { NOT_SENT_KINDS } from "../case/status-read-back";
import { INVALID, isRecord, list, object, string, type CaseIssue } from "../case/read";
import type { CaseAnswer } from "../rule-test/case";
import { isDateToken, ISO_DATE, rowName, type QuoteAnswer } from "./quote-answers";

// The outcome of a new business quote and the read-back of its answers. Spec:
// docs/specs/doing/slice-5-ingestion-and-quotes.md, "Module structure" and "Code style". Plan Task 12.
// The values stay in memory, never in browser storage or a log line.

// One error of a reply with no record (QA/Models/CaseRecordCreation/CaseResponse.cs:42-51).
export type QuoteValidationError = { questionName: string; errorMessage: string };

// The reply of POST /quote/: a CaseResponse (CaseResponse.cs:9-15). Core leaves out a null field
// (DefaultValueHandling.Ignore), so a missing record is null and missing errors are an empty list.
export type QuoteReply = { caseRecord: CaseRecordReply | null; validationErrors: QuoteValidationError[] };

const errorJson = list(object<QuoteValidationError>({ questionName: string, errorMessage: string }));

// The reply, or null when its shape is not Core's. It never throws.
export function parseQuoteReply(json: unknown): QuoteReply | null {
  if (!isRecord(json)) return null;
  let caseRecord: CaseRecordReply | null = null;
  if (json.caseRecord !== undefined && json.caseRecord !== null) {
    caseRecord = parseCaseRecordReply(json.caseRecord).record;
    if (caseRecord === null) return null;
  }
  let validationErrors: QuoteValidationError[] = [];
  if (json.validationErrors !== undefined && json.validationErrors !== null) {
    const issues: CaseIssue[] = [];
    const read = errorJson(json.validationErrors, "$.validationErrors", issues);
    if (read === INVALID) return null;
    validationErrors = read;
  }
  return { caseRecord, validationErrors };
}

// The result of createQuote. An ApiResult of src/client/api.ts has this shape. The domain does not import the
// client, so kind is text here. message is Core's message of a refusal, when the body had one.
export type QuoteSendReply =
  | Readonly<{ ok: true; data: QuoteReply }>
  | Readonly<{ ok: false; kind: string; status?: number; message?: string }>;

// The answers of the new record (GET /cases/caserecords/{id}/answers). ok is false when the read failed or did not
// parse.
export type QuoteReadBack = Readonly<{ ok: true; answers: readonly CaseAnswer[] }> | Readonly<{ ok: false }>;

// One sent answer that the record does not hold with the same value. stored is null when the record has no answer
// of that name. questionName and sent are as Assist sent them.
export type AnswerDifference = { questionName: string; sent: string; stored: string | null };

// differences is null when Assist could not read the answers of the record.
export type QuoteResult =
  | { kind: "done" | "held"; record: CaseRecordReply; differences: AnswerDifference[] | null }
  | { kind: "failed"; reason: string; errors: QuoteValidationError[]; message?: string }
  | { kind: "unknown"; reason: string };

const SEARCH = "Search the cases of the scheme before you send the quote again.";

export const QUOTE_TEXT = {
  notSent: "Assist did not send the quote. SchemeServe did not make a case.",
  invalid: "SchemeServe did not make the quote. It found errors in the answers.",
  noRecord: `SchemeServe answered with no record and no errors. SchemeServe may have made the quote. ${SEARCH}`,
  errorsWithRecord: `SchemeServe sent a record and errors in the same reply. A case may exist. ${SEARCH}`,
  refused: (status: number) =>
    `SchemeServe refused the quote. The reply status was ${status}. SchemeServe may have created or updated the client.`,
  serverError: (status: number) =>
    `SchemeServe reported an error. The reply status was ${status}. SchemeServe may have made the quote. ${SEARCH}`,
  unreadable: `SchemeServe answered, but Assist could not read the reply. SchemeServe may have made the quote. ${SEARCH}`,
  timeout: `SchemeServe did not answer within 2 minutes. SchemeServe may have made the quote. ${SEARCH}`,
  unclear: `Assist did not get a clear answer from SchemeServe. SchemeServe may have made the quote. ${SEARCH}`,
} as const;

const NOT_SENT: ReadonlySet<string> = new Set(NOT_SENT_KINDS);

function inRange(status: number | undefined, low: number, high: number): status is number {
  return status !== undefined && status >= low && status <= high;
}

// A plain decimal number, such as "250" or "250.00". A leading zero stays, so "0250" is not "250".
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

// The value as the compare reads it. A date token is the date of today. A plain number loses the zeros at the end
// of its fraction: on dev, a Money default "0" was stored as "0.00" (request 10a of 2026-11-27).
function comparable(value: string, today: string): string {
  if (isDateToken(value)) return today;
  if (PLAIN_NUMBER.test(value) && value.includes(".")) return value.replace(/0+$/, "").replace(/\.$/, "");
  return value;
}

// The name as the compare reads it: the _Row#<n> form in lower case. Core matches a name with no regard to case
// (QuoteApi/Models/Answers.cs:43-68), and it stores the question's own FormName, so PolicyholderType sent comes
// back as PolicyHolderType (request 10a of 2026-11-27).
function nameKey(name: string): string {
  return rowName(name).toLowerCase();
}

// Each sent answer that the stored answers do not hold with the same value. A null stored value reads as empty: an
// unticked CheckBox is stored as an empty value (request 10b of 2026-11-27). Other values compare as exact text.
// A stored answer that was not sent is not a difference.
export function compareAnswers(sent: readonly QuoteAnswer[], stored: readonly CaseAnswer[], today: string): AnswerDifference[] {
  if (!ISO_DATE.test(today)) throw new Error("today must be a yyyy-MM-dd date.");
  const byName = new Map<string, string | null>();
  for (const answer of stored) {
    const key = nameKey(answer.questionName);
    if (!byName.has(key)) byName.set(key, answer.value);
  }
  const differences: AnswerDifference[] = [];
  for (const answer of sent) {
    const key = nameKey(answer.questionName);
    if (!byName.has(key)) {
      differences.push({ questionName: answer.questionName, sent: answer.value, stored: null });
      continue;
    }
    const value = byName.get(key) ?? null;
    if (comparable(answer.value, today) !== comparable(value ?? "", today)) {
      differences.push({ questionName: answer.questionName, sent: answer.value, stored: value });
    }
  }
  return differences;
}

// 1. A call that the client did not send is failed.
// 2. A 200 with validation errors and no record is failed with each error. A 200 is not success: Core returns
//    the errors with a 200 and no record (QA/BLL/CaseRecordCreationService.cs:602-605).
// 3. A 2xx with a record and validation errors, or with neither, is unknown. A case may exist. Core cannot send a
//    record with errors (CaseRecordCreationService.cs:604).
// 4. A record that is referred or Declined is held. A referred quote shows the figures as 0, and a decline shows
//    only as RecordStatus Declined (CaseRecordCreationService.cs:2432-2446). Any other record is done.
// 5. A 4xx is failed, with Core's message when the body had one. A 4xx can come after Core made or changed the
//    client (CaseRecordCreationService.cs:630-643), so the text says so.
// 6. A 5xx, a 2xx that does not parse, a time-out, or any other failure is unknown. Core may have made the case, and
//    Assist has no record id to read, as compareStatus does for a 5xx. Failed could lead to a second case.
// For done and held, the read-back compares each sent answer with the stored answer (compareAnswers).
export function compareQuote(
  reply: QuoteSendReply,
  readBack: QuoteReadBack | null,
  sent: readonly QuoteAnswer[],
  today: string,
): QuoteResult {
  if (!reply.ok) {
    if (NOT_SENT.has(reply.kind)) return { kind: "failed", reason: QUOTE_TEXT.notSent, errors: [] };
    if (reply.kind === "http" && inRange(reply.status, 400, 499)) {
      const failed: QuoteResult = { kind: "failed", reason: QUOTE_TEXT.refused(reply.status), errors: [] };
      return reply.message === undefined ? failed : { ...failed, message: reply.message };
    }
    if (reply.kind === "http" && inRange(reply.status, 500, 599)) return { kind: "unknown", reason: QUOTE_TEXT.serverError(reply.status) };
    if (reply.kind === "bad-json" && inRange(reply.status, 200, 299)) return { kind: "unknown", reason: QUOTE_TEXT.unreadable };
    if (reply.kind === "timeout") return { kind: "unknown", reason: QUOTE_TEXT.timeout };
    return { kind: "unknown", reason: QUOTE_TEXT.unclear };
  }
  const { caseRecord, validationErrors } = reply.data;
  if (caseRecord !== null && validationErrors.length > 0) return { kind: "unknown", reason: QUOTE_TEXT.errorsWithRecord };
  if (validationErrors.length > 0) return { kind: "failed", reason: QUOTE_TEXT.invalid, errors: validationErrors };
  if (caseRecord === null) return { kind: "unknown", reason: QUOTE_TEXT.noRecord };
  const kind = caseRecord.referred || caseRecord.recordStatus === "Declined" ? "held" : "done";
  const differences = readBack !== null && readBack.ok ? compareAnswers(sent, readBack.answers, today) : null;
  return { kind, record: caseRecord, differences };
}
