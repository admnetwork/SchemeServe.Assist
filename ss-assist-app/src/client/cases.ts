import {
  parseAnswers,
  parseCaseRecord,
  parseMatrix,
  toCaseEndorsement,
  type CaseAnswer,
  type CaseEndorsement,
  type CaseMatrix,
  type CaseRecord,
} from "../domain/rule-test/case";
import type { ApiClient, ApiResult } from "./api";
import { LIBRARY_PAGE_SIZE, readEveryPage, type IsCurrent, type PagedResult } from "./library";
import { isId } from "./schemes";

// Read one case for the rule test, with GET only. Source: ../SchemeServe.Core at 247c7db46. CA is SchemeServe.CasesApi.
// The prefix "cases" is CasesApi (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:32), and the controller
// route is "caserecords" (CA/Controllers/CaseRecordsController.cs:16).
// - GET /cases/caserecords/{id}: BaseApi/Controllers/CrudController.cs:47-72.
// - GET /cases/caserecords/{id}/answers: CaseRecordsController.cs:54-74. A bare list, no paging.
// - GET /cases/caserecords/{id}/matrix: CaseRecordsController.cs:97-112.
// - GET /cases/caserecords/{id}/endorsements: CaseRecordsController.cs:76-95, paged (CA/DAL/CaseRecordsDb.cs:95-119).
// Each function refuses an id that is not a whole number from 1, and then sends no call.
// The values stay in memory with the caller. Nothing here writes to browser storage.

// The largest page of the case endorsements. CaseRecordsDb.cs:111 caps the size at PageOptions.MAX_SIZE.
export const CASE_ENDORSEMENTS_PAGE_SIZE = LIBRARY_PAGE_SIZE;

// The case record id that a person typed, or null when it is not a whole number from 1 to the largest id.
export function parseCaseRecordId(text: string): number | null {
  const match = /^\s*([1-9][0-9]{0,9})\s*$/.exec(text);
  if (!match) return null;
  const id = Number(match[1]);
  return isId(id) ? id : null;
}

export function caseRecordPath(id: number): string {
  return `/cases/caserecords/${id}`;
}

export type CaseRecordRead = {
  record: CaseRecord;
  // The field names of the record that SchemeServe sent. Names only, never values.
  fields: string[];
};

function badJson(status: number): { ok: false; kind: "bad-json"; status: number } {
  return { ok: false, kind: "bad-json", status };
}

// The record of the case. A record without a valid scheme id, or of another case, is bad-json.
export async function getCaseRecord(api: ApiClient, id: number): Promise<ApiResult<CaseRecordRead>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(caseRecordPath(id));
  if (!result.ok) return result;
  const record = parseCaseRecord(result.data);
  if (!record || record.caseRecordId !== id) return badJson(result.status);
  return { ok: true, status: result.status, data: { record, fields: Object.keys(result.data as Record<string, unknown>) } };
}

// The answers of the case. unread counts the items that have no question name.
export async function getAnswers(api: ApiClient, id: number): Promise<ApiResult<{ answers: CaseAnswer[]; unread: number }>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`${caseRecordPath(id)}/answers`);
  if (!result.ok) return result;
  const answers = parseAnswers(result.data);
  return answers ? { ok: true, status: result.status, data: answers } : badJson(result.status);
}

// The matrix of the case: its risk groups with their insurer, and the cover, result, and rate of each question.
export async function getMatrix(api: ApiClient, id: number): Promise<ApiResult<CaseMatrix>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`${caseRecordPath(id)}/matrix`);
  if (!result.ok) return result;
  const matrix = parseMatrix(result.data);
  return matrix ? { ok: true, status: result.status, data: matrix } : badJson(result.status);
}

// Every endorsement on the case, page by page, sorted by the id of the row, ascending.
// Core sets totalItemCount of this route from @@ROWCOUNT after the paged select (CA/DAL/CaseRecordsDb.cs:106-113).
// So the total is the count of rows on that page, not the count of endorsements on the case. A full page of 100 then
// looks like the whole list. The walk ends only at a short or empty page (totalIsPageCount).
// The sort name is the property of DboEndorsement (CA/Models/Endorsement.cs:22), because CaseRecordsDb.cs:103
// matches SortBy to that type (SchemeServe.Libs/SchemeServe.Core.Data/DataMapper/Db.cs:381-399).
export function getCaseEndorsements(
  api: ApiClient,
  id: number,
  isCurrent: IsCurrent = () => true,
): Promise<PagedResult<CaseEndorsement>> {
  if (!isId(id)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readEveryPage(
    api,
    {
      route: `${caseRecordPath(id)}/endorsements`,
      filter: "",
      collection: false,
      totalIsPageCount: true,
      sortBy: "EndorsementsForCaseRecordsId",
      toItem: toCaseEndorsement,
      idOf: (item) => item.endorsementId,
    },
    isCurrent,
  );
}
