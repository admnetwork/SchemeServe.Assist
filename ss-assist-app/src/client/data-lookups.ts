import type { DataLookup } from "../domain/change/lookups";
import type { ApiClient, ApiResult } from "./api";
import { MAX_PAGE_SIZE, readAllPages, type PagedListResult } from "./paged-list";
import { isId } from "./schemes";

// Read the list of data lookups, with GET only. Source: ../SchemeServe.Core at 247c7db46.
// Route: SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:57-58, GET with the query
// options search and PageOptions. "datalookups" is the root route of the service
// (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:36), so the collection option adds the slash.
// listDataLookups never reads a lookup by id. It keeps no rows and no column names.
// The pages sort by id, ascending: Core maps SortBy to the Dbo property DataLookupId
// (SchemeServe.BaseApi/Middleware/AttributeTranslationSupport.cs:14-54, DataLookupsApi/Models/DataLookup.cs:41).
// Core's default direction is DESC (PageOptions.cs:49-50). With DESC, a lookup made during the read moves each later
// page. With ASC, it goes to the end.

// The largest page that Core gives. PageOptions.cs:25.
export const LOOKUP_PAGE_SIZE = MAX_PAGE_SIZE;

// See PagedListResult in paged-list.ts. On "incomplete", the list may have changed during the read, so Assist keeps
// none of it.
export type DataLookupsResult = PagedListResult<DataLookup>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// One list item, or undefined when the shape is not a lookup. Core sends camelCase keys. A null name becomes "".
// DataLookupListItem.cs:13-14.
function toLookup(value: unknown): DataLookup | undefined {
  if (!isObject(value) || !isId(value.dataLookupId)) return undefined;
  if (value.displayName !== null && value.displayName !== undefined && typeof value.displayName !== "string") return undefined;
  return { dataLookupId: value.dataLookupId, displayName: value.displayName ?? "" };
}

// Every data lookup of the account, page by page. isCurrent stops the read when the caller no longer needs the list.
export function listDataLookups(api: ApiClient, isCurrent?: () => boolean): Promise<DataLookupsResult> {
  return readAllPages(api, {
    path: (skip) => `/datalookups?Skip=${skip}&Size=${LOOKUP_PAGE_SIZE}&SortBy=DataLookupId&SortDirection=ASC`,
    toItem: toLookup,
    idOf: (lookup) => lookup.dataLookupId,
    isCurrent,
  });
}

// The rows of one data lookup. Each row is its items in column order, as text or null. Assist keeps no column names.
// A FileLookup question takes its options from the first column (lookupOptions in src/domain/ingest/set-behaviour.ts).
// displayName is the name that Core keeps for the lookup (DataLookup.cs:19), or "" when Core sends none.
export type DataLookupRows = { dataLookupId: number; displayName: string; rows: (string | null)[][] };

export type DataLookupRowsResult =
  | ApiResult<DataLookupRows>
  // The rows are fewer or more than the row count that Core gives.
  | { ok: false; kind: "incomplete"; status: number }
  // The id is not a whole number from 1 to MAX_ID, so no request is sent.
  | { ok: false; kind: "bad-id" };

// One row of Row.cs:5-14. Each item is a string or null: DataLookupDb.cs:265-268 writes each cell with ToString().
function toRow(value: unknown): (string | null)[] | undefined {
  if (!isObject(value) || !Array.isArray(value.items)) return undefined;
  const items: (string | null)[] = [];
  for (const item of value.items) {
    if (item !== null && typeof item !== "string") return undefined;
    items.push(item);
  }
  return items;
}

// Read every row of one data lookup, with GET only. Route: DataLookupsController.cs:105-131, GET datalookups/{id}.
// With no query, Core sets the options to null and gives every row (DataLookupsController.cs:117-120,
// DataLookupDb.cs:151-161). Core refuses a lookup of more than 250,000 rows with 400 (DataLookupService.cs:145-149).
// Columns and rows are OrderedList values, which Newtonsoft writes as JSON arrays. RowCount is the count of all rows,
// and Core leaves it out when it is 0 (DataLookup.cs:76-77).
export async function getDataLookup(api: ApiClient, id: number): Promise<DataLookupRowsResult> {
  if (!isId(id)) return { ok: false, kind: "bad-id" };
  const result = await api.get(`/datalookups/${id}`);
  if (!result.ok) return result;
  const status = result.status;
  const data = result.data;
  const badJson = { ok: false, kind: "bad-json", status } as const;
  if (!isObject(data) || data.dataLookupId !== id || !Array.isArray(data.rows)) return badJson;
  const displayName = data.displayName ?? "";
  if (typeof displayName !== "string") return badJson;
  const rowCount = data.rowCount ?? 0;
  if (typeof rowCount !== "number" || !Number.isInteger(rowCount) || rowCount < 0) return badJson;
  const rows: (string | null)[][] = [];
  for (const value of data.rows) {
    const row = toRow(value);
    if (row === undefined) return badJson;
    rows.push(row);
  }
  if (rows.length !== rowCount) return { ok: false, kind: "incomplete", status };
  return { ok: true, status, data: { dataLookupId: id, displayName, rows } };
}
