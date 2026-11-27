import { parseCaseRecordReply, type CaseRecordReply } from "../domain/case/record-reply";
import { isTargetStatus } from "../domain/case/statuses";
import { readDryRun, type DryRun } from "../domain/quote/dry-run";
import { parseInitialise, REQUEST_ID, type Initialise, type QuoteAnswer } from "../domain/quote/quote-answers";
import type { ApiClient, ApiResult } from "./api";
import { coreMessage } from "./core-message";
import { isId } from "./schemes";

// The quote calls. setStatus is a write. initialise is a read, and validateAll is a check.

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
  const result = await api.post(`/quote/${caseRecordId}:setstatus`, { status: label }, { errorText: true });
  if (!result.ok) {
    if (result.kind !== "http" || !("body" in result)) return result;
    // Only the message leaves this function. The rest of the body, such as a stack trace, is dropped here.
    const message = coreMessage(result.body);
    return message === null ? { ok: false, kind: "http", status: result.status } : { ok: false, kind: "http", status: result.status, message };
  }
  const { record } = parseCaseRecordReply(result.data);
  return record === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: record };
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
