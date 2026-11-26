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
import { parseCaseHistory, type ParsedHistory } from "../domain/case/history";
import { parseReferrals, type ParsedReferrals } from "../domain/case/referrals";
import type { ApiClient, ApiResult } from "./api";
import { LIBRARY_PAGE_SIZE, readEveryPage, type IsCurrent, type PagedResult } from "./library";
import { isId } from "./schemes";

// Read one case for the rule test, with GET only. Source: ../SchemeServe.Core at 247c7db46. CA is SchemeServe.CasesApi.
// The prefix "cases" is CasesApi (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:32), and the controller
// route is "caserecords" (CA/Controllers/CaseRecordsController.cs:16).
// - GET /cases/caserecords/?Cases={caseId}: the list of the case records of one case (BaseApi/Controllers/CrudController.cs:116-127).
//   Cases filters on the policy id, which is the case id (CA/Models/CaseRecordsSearch.cs:57, CA/DAL/CaseRecordsDb.cs:288-291).
//   The list holds only the records of the signed-in site (CaseRecordsDb.cs:227-230). Each item is a CaseRecord
//   (CA/Models/CaseRecord.cs:69-117). Its caseRecordId is the EndorsementId and its caseId is the PolicyId
//   (CA/BLL/CaseRecordsTranslationService.cs:37, :39). totalItemCount counts the whole list (CaseRecordsDb.cs:339).
// - GET /cases/caserecords/{id}: BaseApi/Controllers/CrudController.cs:47-72.
// - GET /cases/caserecords/{id}/answers: CaseRecordsController.cs:54-74. A bare list, no paging.
// - GET /cases/caserecords/{id}/matrix: CaseRecordsController.cs:97-112.
// - GET /cases/caserecords/{id}/endorsements: CaseRecordsController.cs:76-95, paged (CA/DAL/CaseRecordsDb.cs:95-119).
// - GET /cases/{id}/history and GET /cases/caserecords/{id}/referrals: see getCaseHistory and getReferrals.
// Each function refuses an id that is not a whole number from 1, and then sends no call.
// The values stay in memory with the caller. Nothing here writes to browser storage.

// The largest page of the case endorsements. CaseRecordsDb.cs:111 caps the size at PageOptions.MAX_SIZE.
export const CASE_ENDORSEMENTS_PAGE_SIZE = LIBRARY_PAGE_SIZE;

// The case id that a person typed, or null when it is not a whole number from 1 to the largest id.
export function parseCaseId(text: string): number | null {
  const match = /^\s*([1-9][0-9]{0,9})\s*$/.exec(text);
  if (!match) return null;
  const id = Number(match[1]);
  return isId(id) ? id : null;
}

export function caseRecordPath(id: number): string {
  return `/cases/caserecords/${id}`;
}

// The fields of a list item that the choice of the latest record needs.
type CaseRecordOfCase = { caseRecordId: number; caseId: number };

function toCaseRecordOfCase(value: unknown): CaseRecordOfCase | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { caseRecordId, caseId } = value as Record<string, unknown>;
  return isId(caseRecordId) && isId(caseId) ? { caseRecordId, caseId } : undefined;
}

// The latest case record of a case: the largest case record id of the records with that case id.
// caseRecordId is null when the list holds no record of the case. count is the number of records of the case.
// unread is the number of list items that Assist could not read. A difference means that the latest may be another.
export type LatestCaseRecord = { caseRecordId: number | null; count: number; unread: number };

// Every page of the list, with no SortBy and no SortDirection. A SortBy on this route makes SchemeServe return 500.
// CaseRecordsDb.cs:216-218 declares a table variable that already has an EndorsementId column. CaseRecordsDb.cs:208-211
// adds the SortBy column to it again, so SortBy=EndorsementId gives a duplicate column and the SQL fails.
// With no SortBy, Core orders by "ORDER BY 1" (SchemeServe.Libs/SchemeServe.Core.Data/DataMapper/Db.cs:418-424).
// The first column is EndorsementId, the case record id. So the default order is by case record id.
// The choice of the latest record does not use the order. A record of another case id is not counted and not chosen.
export async function getLatestCaseRecord(
  api: ApiClient,
  caseId: number,
  isCurrent: IsCurrent = () => true,
): Promise<ApiResult<LatestCaseRecord> | { ok: false; kind: "dropped" }> {
  if (!isId(caseId)) return { ok: false, kind: "bad-path" };
  const list = await readEveryPage(
    api,
    {
      route: "/cases/caserecords",
      filter: `Cases=${caseId}&`,
      collection: true,
      toItem: toCaseRecordOfCase,
      idOf: (item) => item.caseRecordId,
    },
    isCurrent,
  );
  if (!list.ok) return list;
  const { items, reported } = list.data;
  const ids = items.filter((item) => item.caseId === caseId).map((item) => item.caseRecordId);
  const caseRecordId = ids.length === 0 ? null : Math.max(...ids);
  return { ok: true, status: list.status, data: { caseRecordId, count: ids.length, unread: Math.max(0, reported - items.length) } };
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

// The largest page of the history. PageOptions.MAX_SIZE is 100 (Core.Data/DataStructures/PageOptions.cs:25).
export const HISTORY_PAGE_SIZE = 100;

export function caseHistoryPath(caseId: number): string {
  return `/cases/${caseId}/history`;
}

export function referralsPath(caseRecordId: number): string {
  return `${caseRecordPath(caseRecordId)}/referrals`;
}

// The first page of GET /cases/{id}/history (CA/Controllers/CasesController.cs:102-127), with no SortBy.
// Core gives 403 when one record of the case fails the access check (CasesController.cs:116-122).
// parseCaseHistory sorts the page newest first. Its latest is null when the page is not the whole history.
// A page that is not a PagedList is bad-json. An item that does not parse stays a problem of the page.
export async function getCaseHistory(api: ApiClient, caseId: number): Promise<ApiResult<ParsedHistory>> {
  if (!isId(caseId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`${caseHistoryPath(caseId)}?Skip=0&Size=${HISTORY_PAGE_SIZE}`);
  if (!result.ok) return result;
  const parsed = parseCaseHistory(result.data);
  return parsed.page ? { ok: true, status: result.status, data: parsed } : badJson(result.status);
}

// GET /cases/caserecords/{id}/referrals (CA/Controllers/CaseRecordsController.cs:134-143): a bare list.
// Core returns only the referrals at or below the user's referral authority level (CA/DAL/CaseRecordsDb.cs:487-519).
// A response that is not a list is bad-json. The reasons stay in memory with the caller.
export async function getReferrals(api: ApiClient, caseRecordId: number): Promise<ApiResult<ParsedReferrals>> {
  if (!isId(caseRecordId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(referralsPath(caseRecordId));
  if (!result.ok) return result;
  if (!Array.isArray(result.data)) return badJson(result.status);
  return { ok: true, status: result.status, data: parseReferrals(result.data) };
}
