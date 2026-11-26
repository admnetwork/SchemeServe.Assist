import type { SchemeInsurer } from "../domain/change/insurers";
import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";

// Read the insurers of one scheme, with GET only. Source: ../SchemeServe.Core at 247c7db46.
// Route: SchemeServe.InsurersApi/Controllers/InsurersController.cs:36-37, GET with InsurerQueryOptions from the query.
// "insurers" is the root route of the service (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:48), so the
// collection option adds the slash. InsurerQueryOptions.Schemes (InsurersApi/Models/InsurerQueryOptions.cs:9) keeps the
// insurers that the SchemeInsurers table links to the scheme (InsurersApi/DAL/InsurersDb.cs:69-79).
// The Mono editor reads the same route with no page size, so it shows at most 20 insurers. This read takes every page.
// The pages sort by id, ascending: Core maps SortBy to the Dbo property InsurerId
// (SchemeServe.BaseApi/Middleware/AttributeTranslationSupport.cs:14-59, InsurersData.cs:53, Insurer.cs:62).
// Core's default direction is DESC (PageOptions.cs:49-50). With ASC, an insurer that is added during the read goes to
// the end and does not move a later page.

// The largest page that Core gives. SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:25.
export const INSURER_PAGE_SIZE = 100;

// "incomplete" means that the pages do not join to one whole list: a page is short or too long, the total changed,
// or an id came twice. The list may have changed during the read, so Assist keeps none of it. A short list is never
// given as a whole list.
export type SchemeInsurersResult = ApiResult<SchemeInsurer[]> | { ok: false; kind: "incomplete"; status: number };

type Page = { totalItemCount: number; items: SchemeInsurer[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// One list item, or undefined when the shape is not an insurer. Core sends camelCase keys. A null name becomes "".
// InsurerListItem.cs:8, Insurer.cs:39.
function toInsurer(value: unknown): SchemeInsurer | undefined {
  if (!isObject(value) || !isId(value.insurerId)) return undefined;
  if (value.name !== null && value.name !== undefined && typeof value.name !== "string") return undefined;
  return { insurerId: value.insurerId, name: value.name ?? "" };
}

// Core sends PagedList<T> as an object with the keys skip, size, sortBy, sortDirection, totalItemCount, and items
// (PagedList.cs:15-20). A page with one item that is not an insurer gives undefined. No item is dropped.
function toPage(data: unknown): Page | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const total = data.totalItemCount;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return undefined;
  const items: SchemeInsurer[] = [];
  for (const value of data.items) {
    const insurer = toInsurer(value);
    if (!insurer) return undefined;
    items.push(insurer);
  }
  return { totalItemCount: total, items };
}

// Every insurer of the scheme, page by page. Each page after the first starts at the count read so far.
// Each page must hold exactly the items that the total leaves, up to the page size, so the loop ends.
export async function listSchemeInsurers(api: ApiClient, schemeId: number): Promise<SchemeInsurersResult> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const insurers: SchemeInsurer[] = [];
  const seen = new Set<number>();
  let total: number | undefined;
  for (;;) {
    const path = `/insurers?schemes=${schemeId}&Skip=${insurers.length}&Size=${INSURER_PAGE_SIZE}&SortBy=InsurerId&SortDirection=ASC`;
    const result = await api.get(path, { collection: true });
    if (!result.ok) return result;
    const page = toPage(result.data);
    if (!page) return { ok: false, kind: "bad-json", status: result.status };
    const incomplete = { ok: false, kind: "incomplete", status: result.status } as const;
    if (total !== undefined && page.totalItemCount !== total) return incomplete;
    total = page.totalItemCount;
    if (page.items.length !== Math.min(INSURER_PAGE_SIZE, total - insurers.length)) return incomplete;
    for (const insurer of page.items) {
      if (seen.has(insurer.insurerId)) return incomplete;
      seen.add(insurer.insurerId);
      insurers.push(insurer);
    }
    if (insurers.length === total) return { ok: true, status: result.status, data: insurers };
  }
}
