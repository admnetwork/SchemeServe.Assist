import type { SchemeInsurer } from "../domain/change/insurers";
import type { ApiClient, ApiResult } from "./api";
import { postCreate, type CreateResult } from "./write-issues";
import { MAX_PAGE_SIZE, readAllPages, readListPage, type ListPage, type PagedListResult } from "./paged-list";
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
// the end and does not move a later page. readAllPages also reads the first page again to find other changes.

// The largest page that Core gives. PageOptions.cs:25.
export const INSURER_PAGE_SIZE = MAX_PAGE_SIZE;

// See PagedListResult in paged-list.ts. A short list is never given as a whole list.
export type SchemeInsurersResult = PagedListResult<SchemeInsurer>;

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

// Every insurer of the scheme, page by page. isCurrent stops the read when the caller no longer needs the list.
export async function listSchemeInsurers(api: ApiClient, schemeId: number, isCurrent?: () => boolean): Promise<SchemeInsurersResult> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  return readAllPages(api, {
    path: (skip) => `/insurers?schemes=${schemeId}&Skip=${skip}&Size=${INSURER_PAGE_SIZE}&SortBy=InsurerId&SortDirection=ASC`,
    toItem: toInsurer,
    idOf: (insurer) => insurer.insurerId,
    isCurrent,
  });
}

// Every insurer of the account, page by page, for the add of an insurer to a scheme. Plan: slice 2, Task 25.
// With no Schemes option, Core gives every insurer of the user's master account that is not deleted
// (InsurersApi/DAL/InsurersDb.cs:56-57). The read has the same page rules as listSchemeInsurers. A list that does not
// join gives "incomplete", and Assist keeps none of it.
export async function listAccountInsurers(api: ApiClient, isCurrent?: () => boolean): Promise<SchemeInsurersResult> {
  return readAllPages(api, {
    path: (skip) => `/insurers?Skip=${skip}&Size=${INSURER_PAGE_SIZE}&SortBy=InsurerId&SortDirection=ASC`,
    toItem: toInsurer,
    idOf: (insurer) => insurer.insurerId,
    isCurrent,
  });
}

// One page of the insurers of a scheme, or of the account when schemeId is null, for the source viewer (slice 7
// Task 19). The same route and filter as listSchemeInsurers and listAccountInsurers: InsurersController.cs:36-37,
// InsurersApi/DAL/InsurersDb.cs:56-80. A list item gives the id and the name (InsurerListItem.cs:8, Insurer.cs:39).
// Size is from 1 to 100 (PageOptions.cs:25, :37).
export function readInsurerPage(api: ApiClient, schemeId: number | null, skip: number, size: number): Promise<ApiResult<ListPage<SchemeInsurer>>> {
  if (schemeId !== null && !isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  const filter = schemeId === null ? "" : `schemes=${schemeId}&`;
  return readListPage(api, `/insurers?${filter}Skip=${skip}&Size=${size}&SortBy=InsurerId&SortDirection=ASC`, toInsurer);
}

// One insurer of a scheme with the fields that import needs to create it on another environment. Source:
// ../SchemeServe.Core at e4dafc793. A list item has the fields of InsurerBase (InsurersApi/Models/InsurerListItem.cs:6,
// Models/Insurer.cs:36-50). Slice 7 Task 2. The logo does not move, so the record has no logo path.
export type InsurerRecord = {
  insurerId: number;
  name: string;
  prefix: string;
  policyRefPrefix: string;
  fullname: string;
  regulator: string | null;
  tradeDeclaration: string | null;
};

function text(value: unknown): string | undefined {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : undefined;
}

function nullableText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : undefined;
}

// One list item with its InsurerBase fields, or undefined when the shape is not an insurer.
// A null or absent required text becomes "". A null or absent optional text stays null.
function toInsurerRecord(value: unknown): InsurerRecord | undefined {
  if (!isObject(value) || !isId(value.insurerId)) return undefined;
  const name = text(value.name);
  const prefix = text(value.prefix);
  const policyRefPrefix = text(value.policyRefPrefix);
  const fullname = text(value.fullname);
  const regulator = nullableText(value.regulator);
  const tradeDeclaration = nullableText(value.tradeDeclaration);
  if (name === undefined || prefix === undefined || policyRefPrefix === undefined || fullname === undefined) return undefined;
  if (regulator === undefined || tradeDeclaration === undefined) return undefined;
  return { insurerId: value.insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

// Every insurer of the scheme with its InsurerBase fields, page by page, for the manifest of an export. The read has
// the same route and page rules as listSchemeInsurers.
export async function listSchemeInsurerRecords(
  api: ApiClient,
  schemeId: number,
  isCurrent?: () => boolean,
): Promise<PagedListResult<InsurerRecord>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  return readAllPages(api, {
    path: (skip) => `/insurers?schemes=${schemeId}&Skip=${skip}&Size=${INSURER_PAGE_SIZE}&SortBy=InsurerId&SortDirection=ASC`,
    toItem: toInsurerRecord,
    idOf: (insurer) => insurer.insurerId,
    isCurrent,
  });
}

// The body of POST /insurers/. InsurerInput on InsurerBase (InsurersApi/Models/Insurer.cs:36-55). Name is required,
// letters, digits, and spaces only, up to 50. Prefix and PolicyRefPrefix are required, up to 50 each. Fullname is
// required, up to 256. Regulator (up to 256) and TradeDeclaration (up to 8000) are optional. The logo is a separate
// upload, which slice 7 does not move.
export type InsurerCreateBody = Omit<InsurerRecord, "insurerId">;

// POST /insurers/: create an insurer of the user's master account (CrudController.Post, InsurersController.cs:18-20).
// Core reads the insurer again after the create (InsurersApi/BLL/InsurersService.cs:41-45). The 200 body is Insurer,
// with the new id in insurerId (Insurer.cs:79-82).
export function createInsurer(api: ApiClient, body: InsurerCreateBody): Promise<CreateResult> {
  return postCreate(api, "/insurers", body, "insurerId");
}

// GET /insurers/{id}: one insurer of the user's master account, for the read-back and the resume of an import (slice 7
// Task 10). Route: InsurersApi/Controllers/InsurersController.cs:61. A 404 means that the insurer is not on the target.
export async function getInsurer(api: ApiClient, id: number): Promise<ApiResult<Record<string, unknown>>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/insurers/${id}`);
  if (!result.ok) return result;
  if (!isObject(result.data) || result.data.insurerId !== id) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: result.data };
}

// GET /insurers/{id}: the record of one insurer with its InsurerBase fields, for an insurer of a template that is not on
// the scheme (slice 10 Task 12). Route: InsurersApi/Controllers/InsurersController.cs:61-65. The answer is Insurer, on
// InsurerBase (InsurersApi/Models/Insurer.cs:36-50, :78-90). Core gives only an insurer of the user's master account.
export async function readInsurerRecord(api: ApiClient, id: number): Promise<ApiResult<InsurerRecord>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/insurers/${id}`);
  if (!result.ok) return result;
  const record = toInsurerRecord(result.data);
  if (record === undefined || record.insurerId !== id) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: record };
}
