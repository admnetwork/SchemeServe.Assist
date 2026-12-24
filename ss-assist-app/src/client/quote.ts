import { parseCaseRecordReply, type CaseRecordReply } from "../domain/case/record-reply";
import { isTargetStatus } from "../domain/case/statuses";
import { readDryRun, type DryRun } from "../domain/quote/dry-run";
import { parseInitialise, REQUEST_ID, type Initialise, type QuoteAnswer } from "../domain/quote/quote-answers";
import { parseQuoteReply, type QuoteReply } from "../domain/quote/quote-read-back";
import type { ApiClient, ApiResult, HttpTextFailure } from "./api";
import { coreMessage } from "./core-message";
import { isId } from "./schemes";

// The quote calls. setStatus, createQuote, createAdjustment, and createRenewal are writes. initialise is a read, and validateAll is a check.

// The write call for a case status. It is an entry in WRITE_ROUTES in allowlist.ts.
// POST /quote/{caseRecordId}:setstatus (QA/Controllers/QuoteController.cs:198-205, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). Core reads only status and autoRenew of the body
// (QA/BLL/CaseRecordCreationService.cs:2449-2496, QA/Models/SetStatusRequest.cs:7-30). Assist sends status only,
// because a body with autoRenew changes the DoNotAutoRenew setting of the record (CaseRecordCreationService.cs:2489-2493).

// setStatus refused the label before any call, because it is not one of the 10 target statuses.
export type BadStatus = { ok: false; kind: "bad-status" };

// An error status with Core's message, when the body had one (core-message.ts). The message stays in memory.
export type RefusedWithMessage = { ok: false; kind: "http"; status: number; message: string };

export type SetStatusResult = ApiResult<CaseRecordReply> | BadStatus | RefusedWithMessage;

// Sends one POST with { "status": label }. The label is the text with spaces, such as "On Cover".
// The client sends a write once. It never sends it again after a failure.
// A 2xx reply that does not parse is bad-json with its status. compareStatus then lets the read decide.
export async function setStatus(api: ApiClient, caseRecordId: number, label: string): Promise<SetStatusResult> {
  if (!isId(caseRecordId)) return { ok: false, kind: "bad-path" };
  if (!isTargetStatus(label)) return { ok: false, kind: "bad-status" };
  return postStatus(api, `/quote/${caseRecordId}:setstatus`, { status: label });
}

// The two routes of a user below Administrators (domain/case/status-access.ts). Each one sends one POST, as setStatus does. A
// refusal never goes to another route.
// The body of :setoncover is the autoRenew flag. JSON null leaves DoNotAutoRenew as it is (QuoteController.cs:176-191,
// CaseRecordCreationService.cs, SetStatus: AutoRenew.HasValue). Core takes a null body (BaseApi/Startup.cs:308).
export async function setOnCover(api: ApiClient, caseRecordId: number): Promise<SetStatusResult> {
  if (!isId(caseRecordId)) return { ok: false, kind: "bad-path" };
  return postStatus(api, `/quote/${caseRecordId}:setoncover`, null);
}

// Sets Pending. The route takes no body (QuoteController.cs:156-170).
export async function proceed(api: ApiClient, caseRecordId: number): Promise<SetStatusResult> {
  if (!isId(caseRecordId)) return { ok: false, kind: "bad-path" };
  return postStatus(api, `/quote/${caseRecordId}:proceed`, undefined);
}

async function postStatus(api: ApiClient, path: string, body: unknown): Promise<SetStatusResult> {
  const result = await api.post(path, body, { errorText: true });
  if (!result.ok) return result.kind === "http" && "body" in result ? withMessage(result) : result;
  const { record } = parseCaseRecordReply(result.data);
  return record === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: record };
}

// An error status with Core's message when the body had one. Only the message leaves this file. The rest of the body,
// such as a stack trace, is dropped here.
function withMessage(result: HttpTextFailure): RefusedWithMessage | ApiResult<never> {
  const message = coreMessage(result.body);
  return message === null ? { ok: false, kind: "http", status: result.status } : { ok: false, kind: "http", status: result.status, message };
}

// The quote types that Assist sends, as the names of Core's CaseRecordTypes enum
// (AccountingApi/Models/AccountingEnums.cs:23-30). Core binds the query value and the body field by these names.
export const QUOTE_TYPES = ["FirstPremium", "Adjustment", "Renewal"] as const;
export type QuoteType = (typeof QUOTE_TYPES)[number];

function isQuoteType(value: unknown): value is QuoteType {
  return typeof value === "string" && (QUOTE_TYPES as readonly string[]).includes(value);
}

// The default request of the scheme's published set. GET /quote/schemes/{id}:initialise
// (QA/Controllers/ValidationController.cs:30-54). It is a read, so it runs on every environment. The stage is always
// Quote. A reply for another scheme is bad-json.
export async function initialise(api: ApiClient, schemeId: number, quoteType: QuoteType): Promise<ApiResult<Initialise>> {
  if (!isId(schemeId) || !isQuoteType(quoteType)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/quote/schemes/${schemeId}:initialise?quoteStage=Quote&quoteType=${quoteType}`);
  if (!result.ok) return result;
  const parsed = parseInitialise(result.data);
  if (parsed === null || parsed.schemeId !== schemeId) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: parsed };
}

// The ids of one check: the request id and the set from :initialise, and the quote type.
export type CheckTarget = { requestId: string; schemeId: number; questionSetId: number; quoteType: QuoteType };

// The validation check. POST /quote/{requestId}:validate-all (QA/Controllers/ValidationController.cs:117-127). It is
// in CHECK_ROUTES in allowlist.ts, so it runs on every environment, live included. The body is a QuoteRequest
// (QA/Models/Validation/QuoteRequest.cs:19-27). A request id that Core does not hold gives 404.
// The client sends it once. A 2xx reply that does not parse is bad-json with its status.
export async function validateAll(api: ApiClient, target: CheckTarget, answers: readonly QuoteAnswer[]): Promise<ApiResult<DryRun>> {
  const { requestId, schemeId, questionSetId, quoteType } = target;
  if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return { ok: false, kind: "bad-path" };
  if (!isId(schemeId) || !isId(questionSetId) || !isQuoteType(quoteType)) return { ok: false, kind: "bad-path" };
  const body = { schemeId, questionSetId, quoteType, quoteStage: "Quote", answers };
  const result = await api.post(`/quote/${requestId}:validate-all`, body);
  if (!result.ok) return result;
  const dryRun = readDryRun(result.data);
  return dryRun === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: dryRun };
}

// A new business quote. schemeId and answers always go in the body. clientId and agentId go in only when the person
// picked each one. With no clientId, Core makes the client from the answers. With no agentId, the agent is the
// caller's account (dev, request 8a of 2026-11-27). inceptionDate and expiryDate are the cover dates that no question
// of the set asks, as yyyy-MM-dd. They go in NewQuoteRequest's own fields InceptionDate and ExpiryDate
// (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:16-17). Core reads them at CaseRecordCreationService.cs:384-386.
export type NewQuote = {
  schemeId: number;
  answers: readonly QuoteAnswer[];
  clientId?: number;
  agentId?: number;
  inceptionDate?: string;
  expiryDate?: string;
};

// A real calendar date as yyyy-MM-dd.
function isDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export type CreateQuoteResult = ApiResult<QuoteReply> | RefusedWithMessage;

// The write call for a new business quote. POST /quote/ (QA/Controllers/QuoteController.cs:33-38). It is an entry in
// WRITE_ROUTES in allowlist.ts, so canWrite refuses it on a read-only session. The body is a
// NewQuoteRequestWithAnswers (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:8-20). Assist uses this route, not
// POST /quote/{requestId}, because that route adds to an answer list that is never created (docs/core-issues R13).
// The answers come from quoteAnswers. The client sends the write once. It never sends it again after a failure.
// A 200 can hold validation errors and no record (CaseRecordCreationService.cs:602-605). compareQuote reads that.
// A 2xx reply that does not parse is bad-json with its status.
export async function createQuote(api: ApiClient, quote: NewQuote): Promise<CreateQuoteResult> {
  const { schemeId, answers, clientId, agentId, inceptionDate, expiryDate } = quote;
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  if (clientId !== undefined && !isId(clientId)) return { ok: false, kind: "bad-path" };
  if (agentId !== undefined && !isId(agentId)) return { ok: false, kind: "bad-path" };
  if (inceptionDate !== undefined && !isDate(inceptionDate)) return { ok: false, kind: "bad-path" };
  if (expiryDate !== undefined && !isDate(expiryDate)) return { ok: false, kind: "bad-path" };
  const body: Record<string, unknown> = { schemeId, answers };
  if (clientId !== undefined) body.clientId = clientId;
  if (agentId !== undefined) body.agentId = agentId;
  if (inceptionDate !== undefined) body.inceptionDate = inceptionDate;
  if (expiryDate !== undefined) body.expiryDate = expiryDate;
  const result = await api.post("/quote/", body, { errorText: true });
  if (!result.ok) return result.kind === "http" && "body" in result ? withMessage(result) : result;
  const reply = parseQuoteReply(result.data);
  return reply === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: reply };
}

// An adjustment of an open case (slice 5 Task 16). caseId and the answers that change always go in the body.
// inceptionDate is the effective date as yyyy-MM-dd, and goes in only when set. expiryDate goes in only when set, from
// the ExpiryDate of a quote request (quote request plan Task 25). Core sets it on the new record. With none, Core keeps
// the expiry of the case (QA/BLL/CaseRecordCreationService.cs:422, :2301-2304).
export type NewAdjustment = { caseId: number; answers: readonly QuoteAnswer[]; inceptionDate?: string; expiryDate?: string };

// The write call for an adjustment. POST /quote/adjustment (QA/Controllers/QuoteController.cs:61-68). It is an entry in
// WRITE_ROUTES in allowlist.ts, so canWrite refuses it on a read-only session. The body is an
// AdjustmentRequestWithAnswers (QA/Models/CaseRecordCreation/AdjustmentRequest.cs:8-18). Assist uses this route, not
// POST /quote/{requestId}/adjustment, because that route adds to an answer list that is never created (R13).
// Core takes each answer that is not sent from the latest record, then from the default (CaseRecordCreationService.cs:
// 486-507). The reply is a CaseResponse, as for createQuote. The client sends the write once, and never again after a
// failure. A 2xx reply that does not parse is bad-json with its status.
export async function createAdjustment(api: ApiClient, adjustment: NewAdjustment): Promise<CreateQuoteResult> {
  const { caseId, answers, inceptionDate, expiryDate } = adjustment;
  if (!isId(caseId)) return { ok: false, kind: "bad-path" };
  if (inceptionDate !== undefined && !isDate(inceptionDate)) return { ok: false, kind: "bad-path" };
  if (expiryDate !== undefined && !isDate(expiryDate)) return { ok: false, kind: "bad-path" };
  const body: Record<string, unknown> = { caseId, answers };
  if (inceptionDate !== undefined) body.inceptionDate = inceptionDate;
  if (expiryDate !== undefined) body.expiryDate = expiryDate;
  const result = await api.post("/quote/adjustment", body, { errorText: true });
  if (!result.ok) return result.kind === "http" && "body" in result ? withMessage(result) : result;
  const reply = parseQuoteReply(result.data);
  return reply === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: reply };
}

// A renewal of an open case (slice 5 Task 17). The body holds caseId and the answers that change, and no date.
// RenewalRequest has CaseId only (QA/Models/CaseRecordCreation/RenewalRequest.cs:11-14). Core starts the renewal on the
// renewal date of the case (QA/BLL/CaseRecordCreationService.cs:421).
export type NewRenewal = { caseId: number; answers: readonly QuoteAnswer[] };

// The write call for a renewal. POST /quote/renewal (QA/Controllers/QuoteController.cs:91-98). It is an entry in
// WRITE_ROUTES in allowlist.ts, so canWrite refuses it on a read-only session. Assist uses this route, not
// POST /quote/{requestId}/renewal, because that route adds to an answer list that is never created (R13).
// Core takes each answer that is not sent from the renewal record, then from the default (CaseRecordCreationService.cs:
// 486-507). The reply is a CaseResponse, as for createQuote. The client sends the write once, and never again after a
// failure. A 2xx reply that does not parse is bad-json with its status.
export async function createRenewal(api: ApiClient, renewal: NewRenewal): Promise<CreateQuoteResult> {
  const { caseId, answers } = renewal;
  if (!isId(caseId)) return { ok: false, kind: "bad-path" };
  const result = await api.post("/quote/renewal", { caseId, answers }, { errorText: true });
  if (!result.ok) return result.kind === "http" && "body" in result ? withMessage(result) : result;
  const reply = parseQuoteReply(result.data);
  return reply === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: reply };
}
