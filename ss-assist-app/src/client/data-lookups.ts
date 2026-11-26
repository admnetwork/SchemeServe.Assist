import type { DataLookup } from "../domain/change/lookups";
import type { ApiClient } from "./api";
import { MAX_PAGE_SIZE, readAllPages, type PagedListResult } from "./paged-list";
import { isId } from "./schemes";

// Read the list of data lookups, with GET only. Source: ../SchemeServe.Core at 247c7db46.
// Route: SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:57-58, GET with the query
// options search and PageOptions. "datalookups" is the root route of the service
// (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:36), so the collection option adds the slash.
// The function never reads a lookup by id. It keeps no rows and no column names.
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
