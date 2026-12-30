import type { ApiClient, ApiResult } from "./api";

// Read every page of a Core list route. Source: ../SchemeServe.Core at 247c7db46.
// Core sends PagedList<T> as an object with the keys skip, size, sortBy, sortDirection, totalItemCount, and items
// (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20).

// The largest page that Core gives. SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:25.
export const MAX_PAGE_SIZE = 100;

// "incomplete" means that the pages do not join to one whole list: a page is short or too long, the total changed,
// an id came twice, or the first page changed during the read. Assist keeps none of the list.
// "stopped" means that the caller no longer needs the list, so the read sent no further page.
export type PagedListResult<T> =
  | ApiResult<T[]>
  | { ok: false; kind: "incomplete"; status: number }
  | { ok: false; kind: "stopped" };

export type PagedListOptions<T> = {
  // The path of the page that starts at skip. It must ask for MAX_PAGE_SIZE items and a stable sort.
  path: (skip: number) => string;
  // One item, or undefined when the value does not have the item shape.
  toItem: (value: unknown) => T | undefined;
  // The id of an item. Each id must come once only.
  idOf: (item: T) => number;
  // False when the caller no longer needs the list. The read checks it before each page.
  isCurrent?: () => boolean;
  // False for a route that is not the root route of its service, so the path gets no slash before the query.
  // See CallOptions in api.ts. True when absent.
  collection?: boolean;
};

type Page<T> = { totalItemCount: number; items: T[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A page with one item that does not have the item shape gives undefined. No item is dropped.
function toPage<T>(data: unknown, toItem: (value: unknown) => T | undefined): Page<T> | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const total = data.totalItemCount;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return undefined;
  const items: T[] = [];
  for (const value of data.items) {
    const item = toItem(value);
    if (item === undefined) return undefined;
    items.push(item);
  }
  return { totalItemCount: total, items };
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

// Every item, page by page. Each page after the first starts at the count read so far.
// Each page must hold exactly the items that the total leaves, up to the page size, so the loop ends.
// Core reads each page in a separate query, so the pages are not one snapshot. When the list has more than one page,
// the read takes the first page again at the end. A different total or different ids give "incomplete".
// A change that this check and the other checks cannot see stays possible, for example an add and a delete on a
// later page between two reads.
export async function readAllPages<T>(api: ApiClient, options: PagedListOptions<T>): Promise<PagedListResult<T>> {
  const { path, toItem, idOf } = options;
  const isCurrent = options.isCurrent ?? (() => true);
  const all: T[] = [];
  const seen = new Set<number>();
  let total: number | undefined;
  let firstIds: number[] = [];
  let status = 200;
  for (;;) {
    if (!isCurrent()) return { ok: false, kind: "stopped" };
    const result = await api.get(path(all.length), { collection: options.collection ?? true });
    if (!result.ok) return result;
    status = result.status;
    const page = toPage(result.data, toItem);
    if (!page) return { ok: false, kind: "bad-json", status };
    const incomplete = { ok: false, kind: "incomplete", status } as const;
    if (total !== undefined && page.totalItemCount !== total) return incomplete;
    total = page.totalItemCount;
    if (page.items.length !== Math.min(MAX_PAGE_SIZE, total - all.length)) return incomplete;
    if (all.length === 0) firstIds = page.items.map(idOf);
    for (const item of page.items) {
      const id = idOf(item);
      if (seen.has(id)) return incomplete;
      seen.add(id);
      all.push(item);
    }
    if (all.length === total) break;
  }
  if (all.length <= MAX_PAGE_SIZE) return { ok: true, status, data: all };

  // The list has more than one page. Read the first page again and compare it with the first read.
  if (!isCurrent()) return { ok: false, kind: "stopped" };
  const again = await api.get(path(0), { collection: options.collection ?? true });
  if (!again.ok) return again;
  const page = toPage(again.data, toItem);
  if (!page) return { ok: false, kind: "bad-json", status: again.status };
  if (page.totalItemCount !== total || !sameIds(page.items.map(idOf), firstIds)) {
    return { ok: false, kind: "incomplete", status: again.status };
  }
  return { ok: true, status: again.status, data: all };
}

// One page of a Core list route, for a source viewer of the Context panel (slice 5 Task 9af, slice 7 Task 19). The
// viewer reads one page on open and the next page on More, and keeps the pages only while it is open. total is the
// totalItemCount of the page. A page with one item that does not have the item shape gives "bad-json".
export type ListPage<T> = { items: T[]; total: number };

export async function readListPage<T>(api: ApiClient, path: string, toItem: (value: unknown) => T | undefined): Promise<ApiResult<ListPage<T>>> {
  const result = await api.get(path, { collection: true });
  if (!result.ok) return result;
  const page = toPage(result.data, toItem);
  if (!page) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: { items: page.items, total: page.totalItemCount } };
}
