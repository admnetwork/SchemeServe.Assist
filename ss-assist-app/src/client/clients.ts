import type { CaseProblem, Page } from "../domain/case/read";
import { parseClient, parseClientDetail, parseClientPage, parseClientRow, type CaseClient, type ClientDetail, type ClientRow } from "../domain/case/clients";
import { parseCaseRecordPage } from "../domain/case/record-list";
import type { ApiClient, ApiResult } from "./api";
import type { CaseRecordListPage } from "./cases";
import { encodeQuery, isId } from "./schemes";

// The client search and the case records of one client, with GET only. Source: ../SchemeServe.Core at e4dafc793.
// CL is SchemeServe.ClientsApi. CA is SchemeServe.CasesApi.
// - GET /clients?search={text} (CL/Controllers/ClientsController.cs:34-62). Each item is a ClientListItem
//   (CL/Models/ClientListItem.cs:6-19). Core matches Name or FullTextSearch with LIKE %text% (CL/DAL/ClientsDb.cs:60-64).
//   totalItemCount counts every match (ClientsDb.cs:97). An empty search gives every client (ClientsController.cs:39-42),
//   so blank text sends no call. Core gives 403 for the whole list when one client fails the access check
//   (ClientsController.cs:51-58).
// - GET /cases/caserecords/?Clients={id} (CA/Models/CaseRecordsSearch.cs:56, CA/DAL/CaseRecordsDb.cs:282-285).
//   The records of a client can be on other schemes.
// - GET /clients/{id}: the GetSingle of CrudController (BaseApi/Controllers/CrudController.cs:48-73) under the empty
//   route of ClientsController (CL/Controllers/ClientsController.cs:17-18). It gives one Client (CL/Models/Client.cs:68-72).
//   Core gives 404 when the client is not found, and 403 when the access check fails (CrudController.cs:51-58).
// The search text and the client names stay in memory with the caller. No result holds the search text.

// One page. PageOptions.MAX_SIZE is 100 (Core.Data/DataStructures/PageOptions.cs:25).
export const CLIENT_SEARCH_PAGE_SIZE = 100;

// Core puts the text in a LIKE pattern (CL/DAL/ClientsDb.cs:60-64). In SQL Server, %, _ and [ are wildcards there.
// Each one goes in brackets, so that it matches as a literal character. agents.ts uses it too.
export function escapeLike(text: string): string {
  return text.replace(/[%_[]/g, (character) => `[${character}]`);
}

// The path of the search, or null for blank text. Then no call goes.
export function clientSearchPath(text: string): string | null {
  const search = text.trim();
  if (search === "") return null;
  // The trailing slash matters: the gateway redirects /clients?… to /clients/?…, and a browser refuses a redirect on
  // a CORS preflight (Nic's labs run, 2026-11-30). The other list routes, such as /rules/?, have the slash.
  return `/clients/?search=${encodeQuery(escapeLike(search))}&Size=${CLIENT_SEARCH_PAGE_SIZE}&Skip=0`;
}

// more is true when more clients match than the page holds.
export type ClientSearchPage = { page: Page<ClientRow>; problems: CaseProblem[]; more: boolean };

function badJson(status: number): { ok: false; kind: "bad-json"; status: number } {
  return { ok: false, kind: "bad-json", status };
}

// The first page of the search. A page that is not a PagedList is bad-json. An item that does not parse is a problem.
export async function searchClients(api: ApiClient, text: string): Promise<ApiResult<ClientSearchPage>> {
  const path = clientSearchPath(text);
  if (path === null) return { ok: false, kind: "bad-path" };
  const result = await api.get(path);
  if (!result.ok) return result;
  const { page, problems } = parseClientPage(result.data);
  if (!page) return badJson(result.status);
  const sent = page.items.length + problems.length;
  return { ok: true, status: result.status, data: { page, problems, more: page.totalItemCount > sent } };
}

// The path of the first page of the records of a client. No SortBy: see listCaseRecords in cases.ts.
export function clientRecordsPath(clientId: number): string {
  return `/cases/caserecords/?Clients=${clientId}&Skip=0&Size=${CLIENT_SEARCH_PAGE_SIZE}`;
}

// The first page of the case records of a client, newest first by case record id.
export async function listClientCaseRecords(api: ApiClient, clientId: number): Promise<ApiResult<CaseRecordListPage>> {
  if (!isId(clientId)) return { ok: false, kind: "bad-path" };
  const path = clientRecordsPath(clientId);
  const result = await api.get(path);
  if (!result.ok) return result;
  const { page, problems } = parseCaseRecordPage(result.data);
  return page ? { ok: true, status: result.status, data: { page, problems, path } } : badJson(result.status);
}

export function clientPath(clientId: number): string {
  return `/clients/${clientId}`;
}

// One client: the name fields for the case summary, and detail for "Hide personal data" (slice 13 Task 14). detail is null when a
// field other than a name does not parse. A reply that does not parse, or that names another client, is bad-json.
export async function getClient(api: ApiClient, clientId: number): Promise<ApiResult<CaseClient & { detail: ClientDetail | null }>> {
  if (!isId(clientId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(clientPath(clientId));
  if (!result.ok) return result;
  const client = parseClient(result.data, clientId);
  return client ? { ok: true, status: result.status, data: { ...client, detail: parseClientDetail(result.data, clientId) ?? null } } : badJson(result.status);
}

// One client as a row of the client picker, with its reference and its bad client flag (slice 5 Task 23). GET only.
// A reply that does not parse, or that names another client, is bad-json.
export async function getClientRow(api: ApiClient, clientId: number): Promise<ApiResult<ClientRow>> {
  if (!isId(clientId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(clientPath(clientId));
  if (!result.ok) return result;
  const client = parseClientRow(result.data, clientId);
  return client ? { ok: true, status: result.status, data: client } : badJson(result.status);
}

// The fields of one client that Core sets from the answers of a new quote, for the read-back of slice 5 Task 20.
// GET only. A reply that does not parse, or that names another client, is bad-json.
export async function getClientDetail(api: ApiClient, clientId: number): Promise<ApiResult<ClientDetail>> {
  if (!isId(clientId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(clientPath(clientId));
  if (!result.ok) return result;
  const client = parseClientDetail(result.data, clientId);
  return client ? { ok: true, status: result.status, data: client } : badJson(result.status);
}
