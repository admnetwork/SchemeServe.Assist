import { parseCaseRecordPage } from "../domain/case/record-list";
import type { ApiClient, ApiResult } from "./api";
import type { CaseRecordListPage } from "./cases";
import { isId } from "./schemes";

// The case records of a search in "Open or find" (slice 19 Task 30). GET only. Source: ../SchemeServe.Core at e08358c00.
// GET /cases/caserecords/ takes a list of ids for each filter below (CasesApi/Models/CaseRecordsSearch.cs:45-59).
// CasesApi/DAL/CaseRecordsDb.cs filters on the policy id for Cases (:295-299), and on the endorsement id for CaseRecords
// (:301-305). It filters on the client id for Clients (:289-293), and on the account id for Agents (:283-287).
// The list has only the records of the signed-in site. It has no filter for the name of a client or of an agent. So a search
// by name reads the clients or the agents first, and gives their ids here.
// There is no SortBy, because a SortBy on this route makes SchemeServe return 500. The order is newest first by record id.

export type RecordFilter = "Cases" | "CaseRecords" | "Clients" | "Agents";

// PageOptions.MAX_SIZE is 100 (Core.Data/DataStructures/PageOptions.cs:25). A search gives the ids of one page at most.
export const FOUND_PAGE_SIZE = 100;

// The first page of the records with one of the ids. With no id, Core gives every record, so that sends no call.
export async function listFoundRecords(api: ApiClient, filter: RecordFilter, ids: readonly number[]): Promise<ApiResult<CaseRecordListPage>> {
  if (ids.length === 0 || ids.length > FOUND_PAGE_SIZE || !ids.every(isId)) return { ok: false, kind: "bad-path" };
  const path = `/cases/caserecords/?${ids.map((id) => `${filter}=${id}`).join("&")}&Skip=0&Size=${FOUND_PAGE_SIZE}`;
  const result = await api.get(path);
  if (!result.ok) return result;
  const { page, problems } = parseCaseRecordPage(result.data);
  return page ? { ok: true, status: result.status, data: { page, problems, path } } : { ok: false, kind: "bad-json", status: result.status };
}
