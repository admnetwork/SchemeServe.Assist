import type { DataLookup } from "../domain/change/lookups";
import type { ApiClient, ApiResult } from "./api";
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

// The largest page that Core gives. SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:25.
export const LOOKUP_PAGE_SIZE = 100;

// "incomplete" means that the pages do not join to one whole list: a page is short or too long, the total changed,
// or an id came twice. The list may have changed during the read, so Assist keeps none of it.
export type DataLookupsResult = ApiResult<DataLookup[]> | { ok: false; kind: "incomplete"; status: number };

type Page = { totalItemCount: number; items: DataLookup[] };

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

// Core sends PagedList<T> as an object with the keys skip, size, sortBy, sortDirection, totalItemCount, and items
// (PagedList.cs:15-20). A page with one item that is not a lookup gives undefined. No item is dropped.
function toPage(data: unknown): Page | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const total = data.totalItemCount;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return undefined;
  const items: DataLookup[] = [];
  for (const value of data.items) {
    const lookup = toLookup(value);
    if (!lookup) return undefined;
    items.push(lookup);
  }
  return { totalItemCount: total, items };
}

// Every data lookup of the account, page by page. Each page after the first starts at the count read so far.
// Each page must hold exactly the items that the total leaves, up to the page size, so the loop ends.
export async function listDataLookups(api: ApiClient): Promise<DataLookupsResult> {
  const lookups: DataLookup[] = [];
  const seen = new Set<number>();
  let total: number | undefined;
  for (;;) {
    const path = `/datalookups?Skip=${lookups.length}&Size=${LOOKUP_PAGE_SIZE}&SortBy=DataLookupId&SortDirection=ASC`;
    const result = await api.get(path, { collection: true });
    if (!result.ok) return result;
    const page = toPage(result.data);
    if (!page) return { ok: false, kind: "bad-json", status: result.status };
    const incomplete = { ok: false, kind: "incomplete", status: result.status } as const;
    if (total !== undefined && page.totalItemCount !== total) return incomplete;
    total = page.totalItemCount;
    if (page.items.length !== Math.min(LOOKUP_PAGE_SIZE, total - lookups.length)) return incomplete;
    for (const lookup of page.items) {
      if (seen.has(lookup.dataLookupId)) return incomplete;
      seen.add(lookup.dataLookupId);
      lookups.push(lookup);
    }
    if (lookups.length === total) return { ok: true, status: result.status, data: lookups };
  }
}
