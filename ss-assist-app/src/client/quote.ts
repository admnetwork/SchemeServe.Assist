import { parseCaseRecordReply, type CaseRecordReply } from "../domain/case/record-reply";
import { isTargetStatus } from "../domain/case/statuses";
import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";

// The write call for a case status. It is an entry in WRITE_ROUTES in allowlist.ts.
// POST /quote/{caseRecordId}:setstatus (QA/Controllers/QuoteController.cs:198-205, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). Core reads only status and autoRenew of the body
// (QA/BLL/CaseRecordCreationService.cs:2449-2496, QA/Models/SetStatusRequest.cs:7-30). Assist sends status only,
// because a body with autoRenew changes the DoNotAutoRenew setting of the record (CaseRecordCreationService.cs:2489-2493).

// setStatus refused the label before any call, because it is not one of the 10 target statuses.
export type BadStatus = { ok: false; kind: "bad-status" };

export type SetStatusResult = ApiResult<CaseRecordReply> | BadStatus;

// Sends one POST with { "status": label }. The label is the text with spaces, such as "On Cover".
// The client sends a write once. It never sends it again after a failure.
// A 2xx reply that does not parse is bad-json with its status. compareStatus then lets the read decide.
export async function setStatus(api: ApiClient, caseRecordId: number, label: string): Promise<SetStatusResult> {
  if (!isId(caseRecordId)) return { ok: false, kind: "bad-path" };
  if (!isTargetStatus(label)) return { ok: false, kind: "bad-status" };
  const result = await api.post(`/quote/${caseRecordId}:setstatus`, { status: label });
  if (!result.ok) return result;
  const { record } = parseCaseRecordReply(result.data);
  return record === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: record };
}
