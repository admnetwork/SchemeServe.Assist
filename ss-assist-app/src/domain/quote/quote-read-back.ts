import type { ClientDetail } from "../case/clients";
import { parseCaseRecordReply, type CaseRecordReply } from "../case/record-reply";
import { NOT_SENT_KINDS } from "../case/status-read-back";
import { INVALID, isRecord, list, object, string, type CaseIssue } from "../case/read";
import type { CaseAnswer } from "../rule-test/case";
import type { ProposedClientField, ProposedClientResult } from "./proposed-client";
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

// The fixed text of each outcome. QUOTE_TEXT is for new business, ADJUSTMENT_TEXT for an adjustment, and RENEWAL_TEXT
// for a renewal.
export type QuoteResultText = {
  notSent: string;
  invalid: string;
  noRecord: string;
  errorsWithRecord: string;
  // message is Core's message of the refusal, when the body had one.
  refused: (status: number, message?: string) => string;
  serverError: (status: number) => string;
  unreadable: string;
  timeout: string;
  unclear: string;
};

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
} as const satisfies QuoteResultText;

const READ_CASE = "Open the case again and read its records before you send the adjustment again.";

// The messages of CreateAdjustment's refusals before it calls ProcessQuoteRequest, so before the adjustment record
// starts at :471 (QA/BLL/CaseRecordCreationService.cs:185, :192-193, :196, :202-203, :208, :213-214, :221, :224).
// After one of these, SchemeServe changed nothing.
const REFUSED_BEFORE_RECORD: ReadonlySet<string> = new Set([
  "You can't create an adjustment while there is one in progress for this policy.",
  "This case has an existing adjustment, it needs to be discarded, cancelled, declined or marked NTU to continue.",
  "Case must be on cover.",
  "This case cannot be adjusted by Clients.",
  "This case cannot be adjusted by Agents.",
  "This case has expired.",
  "This case has an adjustment created today, it needs to be discarded, cancelled, declined or marked NTU to continue.",
  "This case cannot currently be adjusted.",
  "Cases by for this client cannot currently be adjusted.",
]);

// The text of an adjustment (slice 5 Task 16). Core starts the adjustment record at CaseRecordCreationService.cs:471,
// before it checks the answers (:600-605) and before it updates the client (:629-636). The code of InitiateAdjustment is
// not in Core's source, so Assist cannot tell whether a failure after :471 leaves a record. A second send then gets
// Core's refusal of an adjustment in progress (:182-186), not a second adjustment. So a refusal and a reply with errors
// stay failed. For a refusal before :471 the text says that SchemeServe changed nothing. Otherwise it says what may remain.
export const ADJUSTMENT_TEXT = {
  notSent: "Assist did not send the adjustment. SchemeServe did not change the case.",
  invalid: `SchemeServe did not make the adjustment. It found errors in the answers. SchemeServe may have started an adjustment record. ${READ_CASE}`,
  noRecord: `SchemeServe answered with no record and no errors. SchemeServe may have made the adjustment. ${READ_CASE}`,
  errorsWithRecord: `SchemeServe sent a record and errors in the same reply. An adjustment may exist. ${READ_CASE}`,
  refused: (status: number, message?: string) =>
    message !== undefined && REFUSED_BEFORE_RECORD.has(message.trim())
      ? `SchemeServe refused the adjustment. The reply status was ${status}. It did not change the case.`
      : `SchemeServe refused the adjustment. The reply status was ${status}. SchemeServe may have updated the client, or started an adjustment record. ${READ_CASE}`,
  serverError: (status: number) => `SchemeServe reported an error. The reply status was ${status}. SchemeServe may have made the adjustment. ${READ_CASE}`,
  unreadable: `SchemeServe answered, but Assist could not read the reply. SchemeServe may have made the adjustment. ${READ_CASE}`,
  timeout: `SchemeServe did not answer within 2 minutes. SchemeServe may have made the adjustment. ${READ_CASE}`,
  unclear: `Assist did not get a clear answer from SchemeServe. SchemeServe may have made the adjustment. ${READ_CASE}`,
} as const satisfies QuoteResultText;

const READ_RENEWAL = "Open the case again and read its records before you send the renewal again.";

// The messages of CreateRenewal's refusals before it calls ProcessQuoteRequest, so before the renewal record starts at
// :475 (QA/BLL/CaseRecordCreationService.cs:251, :259, :268-269, :277, :280). After one of these, SchemeServe changed
// nothing. The message of :262 holds a date, so it matches by its start and its end.
const RENEWAL_REFUSED_BEFORE_RECORD: ReadonlySet<string> = new Set([
  "Cases on this scheme are not renewable.",
  "Case record must be on cover.",
  "This case cannot be renewed by Clients.",
  "This case cannot be renewed by Agents.",
  "This case cannot currently be renewed.",
  "Cases by for this client cannot currently be renewed.",
]);
const RENEWABLE_FROM = /^Case record cannot be renewed until .+\.$/;

function renewalRefusedBeforeRecord(message: string | undefined): boolean {
  if (message === undefined) return false;
  const text = message.trim();
  return RENEWAL_REFUSED_BEFORE_RECORD.has(text) || RENEWABLE_FROM.test(text);
}

// The text of a renewal (slice 5 Task 17). Core starts the renewal record at CaseRecordCreationService.cs:475, before it
// checks the answers (:600-605) and before it patches the client of the case (:629-636). The code of InitiateRenewal is
// not in Core's source, so Assist cannot tell whether a failure after :475 leaves a record. A second send meets the
// guard of :255-262: Core renews only a latest record that is On Cover and OkForRenewal. So a refusal and a reply with
// errors stay failed, as for an adjustment. For a refusal before :475 the text says that SchemeServe changed nothing.
export const RENEWAL_TEXT = {
  notSent: "Assist did not send the renewal. SchemeServe did not change the case.",
  invalid: `SchemeServe did not make the renewal. It found errors in the answers. SchemeServe may have started a renewal record. ${READ_RENEWAL}`,
  noRecord: `SchemeServe answered with no record and no errors. SchemeServe may have made the renewal. ${READ_RENEWAL}`,
  errorsWithRecord: `SchemeServe sent a record and errors in the same reply. A renewal may exist. ${READ_RENEWAL}`,
  refused: (status: number, message?: string) =>
    renewalRefusedBeforeRecord(message)
      ? `SchemeServe refused the renewal. The reply status was ${status}. It did not change the case.`
      : `SchemeServe refused the renewal. The reply status was ${status}. SchemeServe may have updated the client, or started a renewal record. ${READ_RENEWAL}`,
  serverError: (status: number) => `SchemeServe reported an error. The reply status was ${status}. SchemeServe may have made the renewal. ${READ_RENEWAL}`,
  unreadable: `SchemeServe answered, but Assist could not read the reply. SchemeServe may have made the renewal. ${READ_RENEWAL}`,
  timeout: `SchemeServe did not answer within 2 minutes. SchemeServe may have made the renewal. ${READ_RENEWAL}`,
  unclear: `Assist did not get a clear answer from SchemeServe. SchemeServe may have made the renewal. ${READ_RENEWAL}`,
} as const satisfies QuoteResultText;

const NOT_SENT: ReadonlySet<string> = new Set(NOT_SENT_KINDS);

function inRange(status: number | undefined, low: number, high: number): status is number {
  return status !== undefined && status >= low && status <= high;
}

// A plain decimal number, such as "250" or "250.00". A leading zero stays, so "0250" is not "250".
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

// The value as the compare reads it. A date token is the date of today. A plain number loses the zeros at the end
// of its fraction: on dev, a Money default "0" was stored as "0.00" (request 10a of 2026-11-27).
// adjustment-delta.ts uses it too, so that a value that reads the same is no change.
export function comparable(value: string, today: string): string {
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

// Each sent answer beside the answer that the record stores, in the order of the send. A null stored value reads as empty: an
// unticked CheckBox is stored as an empty value (request 10b of 2026-11-27). Other values compare as exact text. A record
// with no answer for a box that is not ticked holds the same state. A stored answer that was not sent is not in the list.
export type ComparedAnswer = AnswerDifference & { matches: boolean };

export function comparedAnswers(sent: readonly QuoteAnswer[], stored: readonly CaseAnswer[], today: string): ComparedAnswer[] {
  if (!ISO_DATE.test(today)) throw new Error("today must be a yyyy-MM-dd date.");
  const byName = new Map<string, string | null>();
  for (const answer of stored) {
    const key = nameKey(answer.questionName);
    if (!byName.has(key)) byName.set(key, answer.value);
  }
  return sent.map(({ questionName, value }) => {
    const key = nameKey(questionName);
    const own = byName.get(key) ?? null;
    const matches = byName.has(key) ? comparable(value, today) === comparable(own ?? "", today) : value === "";
    return { questionName, sent: value, stored: own, matches };
  });
}

// Each sent answer that the stored answers do not hold with the same value.
export function compareAnswers(sent: readonly QuoteAnswer[], stored: readonly CaseAnswer[], today: string): AnswerDifference[] {
  return comparedAnswers(sent, stored, today).flatMap(({ matches, ...answer }) => (matches ? [] : [answer]));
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
// text gives the words of each outcome: QUOTE_TEXT by default, ADJUSTMENT_TEXT for an adjustment, RENEWAL_TEXT for a
// renewal.
export function compareQuote(
  reply: QuoteSendReply,
  readBack: QuoteReadBack | null,
  sent: readonly QuoteAnswer[],
  today: string,
  text: QuoteResultText = QUOTE_TEXT,
): QuoteResult {
  if (!reply.ok) {
    if (NOT_SENT.has(reply.kind)) return { kind: "failed", reason: text.notSent, errors: [] };
    if (reply.kind === "http" && inRange(reply.status, 400, 499)) {
      const failed: QuoteResult = { kind: "failed", reason: text.refused(reply.status, reply.message), errors: [] };
      return reply.message === undefined ? failed : { ...failed, message: reply.message };
    }
    if (reply.kind === "http" && inRange(reply.status, 500, 599)) return { kind: "unknown", reason: text.serverError(reply.status) };
    if (reply.kind === "bad-json" && inRange(reply.status, 200, 299)) return { kind: "unknown", reason: text.unreadable };
    if (reply.kind === "timeout") return { kind: "unknown", reason: text.timeout };
    return { kind: "unknown", reason: text.unclear };
  }
  const { caseRecord, validationErrors } = reply.data;
  if (caseRecord !== null && validationErrors.length > 0) return { kind: "unknown", reason: text.errorsWithRecord };
  if (validationErrors.length > 0) return { kind: "failed", reason: text.invalid, errors: validationErrors };
  if (caseRecord === null) return { kind: "unknown", reason: text.noRecord };
  const kind = caseRecord.referred || caseRecord.recordStatus === "Declined" ? "held" : "done";
  const differences = readBack !== null && readBack.ok ? compareAnswers(sent, readBack.answers, today) : null;
  return { kind, record: caseRecord, differences };
}

// The fields of the new client that the read-back compares (slice 5 Task 20), in the order of the card. The email is
// not a field of the client: Core sends it to the Emails API (CaseRecordCreationService.cs:1226-1234), so GET
// /clients/{id} does not give it.
const CLIENT_COMPARED: readonly Exclude<ProposedClientField, "email">[] = [
  "name",
  "title",
  "firstname",
  "surname",
  "address1",
  "address2",
  "townCity",
  "county",
  "postcode",
  "businessDescription",
  "phoneNo",
  "mobileNumber",
  "dateOfBirth",
];

// The date part of Core's DateTime text, such as "1980-05-01" of "1980-05-01T00:00:00". Other text stays as it is.
function datePart(value: string | null): string | null {
  if (value === null) return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/.exec(value);
  return match === null ? value : match[1]!;
}

// Each field of the new client that differs from the proposed client. Null and empty read the same. Other values compare
// as exact text. A date of birth that Core reads with the server culture is not compared.
export function compareClient(proposed: ProposedClientResult, stored: ClientDetail): ProposedClientField[] {
  const differences: ProposedClientField[] = [];
  for (const field of CLIENT_COMPARED) {
    if (field === "dateOfBirth" && proposed.dateOfBirthUnsure) continue;
    const want = proposed.client[field] ?? "";
    const got = (field === "dateOfBirth" ? datePart(stored.dateOfBirth) : stored[field]) ?? "";
    if (want !== got) differences.push(field);
  }
  return differences;
}
