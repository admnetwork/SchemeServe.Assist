import type { TemplateRead, UnreadTemplate } from "../domain/bundle/templates";
import { TEMPLATE_FILE_ORIGINS, TEMPLATE_FILE_PATH, type EnvironmentName } from "../domain/environments";
import type { DocumentTemplateItem, LibraryEndorsement } from "../domain/rules/library";
import type { EndorsementPatchOp } from "../domain/bundle/endorsement-update";
import type { ApiClient, ApiResult, ErrorTextResult } from "./api";
import type { FetchLike } from "./auth";
import { readListPage, type ListPage } from "./paged-list";
import { isId } from "./schemes";
import { REQUEST_ID } from "../domain/quote/quote-answers";
import { isInsurerIdOrAny, postCreate, saveIssuesOf, type CreateResult, type SaveRefused } from "./write-issues";
import { isTextPatch, type TextPatchOp } from "./text-patch";

// Read the endorsement library and the document templates of one scheme, with GET only.
// Source: ../SchemeServe.Core at 247c7db46.
// - GET /endorsements?Schemes={id}: EndorsementsApi/Controllers/EndorsementsController.cs:30-39, search fields
//   in EndorsementsApi/Models/EndorsementLibs.cs:16-23, filter in EndorsementsApi/DAL/EndorsementLibsDb.cs:98-101.
// - GET /documenttemplates?Schemes={id}: DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:47-68,
//   filter in DocumentTemplatesApi/DAL/DocumentTemplateDb.cs:98-102. Core gives 403 for the whole list when the
//   user may not read one template (:58-65).
// "endorsements" and "documenttemplates" are root routes of their services
// (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:39, :41), so the collection option adds the slash.
//
// Each read walks every page, sorted by id, ascending. Core's default direction is DESC (PageOptions.cs:49-50).
// With ASC, an item made during the read goes to the end and does not move the later pages.
// The result holds the items that Assist read and the count that Core reported. The caller compares them.
// A difference is a problem for "Not read", never a silent cut. An item that Assist cannot read, or an id that
// comes twice, is not kept, so the difference shows it.

// The largest page that Core gives. SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:25.
export const LIBRARY_PAGE_SIZE = 100;

export type PagedRead<T> = {
  items: T[];
  // The largest totalItemCount of the pages. A list that grew or shrank during the read then shows a difference.
  // For a walk with totalIsPageCount, the count of rows that SchemeServe sent on all pages.
  reported: number;
};

// "dropped": the read stopped between two pages, because the caller no longer needs it, for example after a new open
// or a change of session. The caller shows nothing from it.
export type PagedResult<T> = ApiResult<PagedRead<T>> | { ok: false; kind: "dropped" };

// True while the caller still needs the read. The walk asks before each page after the first.
export type IsCurrent = () => boolean;

// The paths that Context shows for each source.
export function endorsementLibraryPath(schemeId: number): string {
  return `/endorsements/?Schemes=${schemeId}`;
}

export function documentTemplatesPath(schemeId: number): string {
  return `/documenttemplates/?Schemes=${schemeId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function toEndorsement(value: unknown): LibraryEndorsement | undefined {
  if (!isObject(value) || !isId(value.endorsementLibId) || !isInteger(value.insurerId) || !isText(value.identifier ?? null)) return undefined;
  return { endorsementLibId: value.endorsementLibId, identifier: (value.identifier ?? null) as string | null, insurerId: value.insurerId };
}

function toTemplate(value: unknown): DocumentTemplateItem | undefined {
  if (!isObject(value) || !isId(value.documentTemplateId) || !isInteger(value.insurerId) || !isText(value.name ?? null)) return undefined;
  return { documentTemplateId: value.documentTemplateId, name: (value.name ?? null) as string | null, insurerId: value.insurerId };
}

type Page = { totalItemCount: number; items: unknown[] };

// Core sends PagedList<T> as an object with the keys skip, size, sortBy, sortDirection, totalItemCount, and items
// (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20).
function toPage(data: unknown): Page | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const total = data.totalItemCount;
  if (!isInteger(total) || total < 0) return undefined;
  return { totalItemCount: total, items: data.items };
}

export type Walk<T> = {
  route: string;
  // The filter pairs before the page pairs, each with a "&" at the end, such as "Schemes=12&". "" for no filter.
  filter: string;
  // True for the root route of a service. See CallOptions in api.ts.
  collection: boolean;
  // True for a route whose totalItemCount is the count of rows on the page, not the count of the whole list.
  // The walk then ends only at a short or empty page, and reported is the count of rows that the walk got.
  // So reported then counts what SchemeServe sent, and a difference shows only items that Assist could not read.
  totalIsPageCount?: boolean;
  // The id property of the item, also the SortBy value. Core maps it to the Dbo property of the same name
  // (SchemeServe.BaseApi/Middleware/AttributeTranslationSupport.cs:14-59).
  // Omit it for a route that fails with a SortBy. The walk then sends no SortBy and no SortDirection.
  sortBy?: string;
  toItem: (value: unknown) => T | undefined;
  idOf: (item: T) => number;
};

// Each page after the first starts at the count of rows read so far. The walk ends at a short or empty page,
// or when the rows read reach the largest total. The caller checks the ids in the route and the filter.
export async function readEveryPage<T>(api: ApiClient, walk: Walk<T>, isCurrent: IsCurrent): Promise<PagedResult<T>> {
  const items: T[] = [];
  const seen = new Set<number>();
  let offset = 0;
  let reported = 0;
  for (;;) {
    if (offset > 0 && !isCurrent()) return { ok: false, kind: "dropped" };
    const sort = walk.sortBy === undefined ? "" : `&SortBy=${walk.sortBy}&SortDirection=ASC`;
    const path = `${walk.route}?${walk.filter}Skip=${offset}&Size=${LIBRARY_PAGE_SIZE}${sort}`;
    const result = await api.get(path, { collection: walk.collection });
    if (!result.ok) return result;
    const page = toPage(result.data);
    if (!page) return { ok: false, kind: "bad-json", status: result.status };
    offset += page.items.length;
    reported = walk.totalIsPageCount ? offset : Math.max(reported, page.totalItemCount);
    for (const value of page.items) {
      const item = walk.toItem(value);
      if (item === undefined || seen.has(walk.idOf(item))) continue;
      seen.add(walk.idOf(item));
      items.push(item);
    }
    const last = page.items.length < LIBRARY_PAGE_SIZE || (!walk.totalIsPageCount && offset >= reported);
    if (last) return { ok: true, status: result.status, data: { items, reported } };
  }
}

// Every endorsement of the scheme's library, page by page.
export function getEndorsementLibrary(
  api: ApiClient,
  schemeId: number,
  isCurrent: IsCurrent = () => true,
): Promise<PagedResult<LibraryEndorsement>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readEveryPage(
    api,
    {
      route: "/endorsements",
      filter: `Schemes=${schemeId}&`,
      collection: true,
      sortBy: "EndorsementLibId",
      toItem: toEndorsement,
      idOf: (item) => item.endorsementLibId,
    },
    isCurrent,
  );
}

// Every document template of the scheme, page by page.
export function getDocumentTemplates(
  api: ApiClient,
  schemeId: number,
  isCurrent: IsCurrent = () => true,
): Promise<PagedResult<DocumentTemplateItem>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readEveryPage(
    api,
    {
      route: "/documenttemplates",
      filter: `Schemes=${schemeId}&`,
      collection: true,
      sortBy: "DocumentTemplateId",
      toItem: toTemplate,
      idOf: (item) => item.documentTemplateId,
    },
    isCurrent,
  );
}

// One page of the endorsement library of a scheme, for the source viewer (slice 7 Task 19). The list item gives the id,
// the identifier (the code), the title, and the insurer (EndorsementsApi/Models/EndorsementLibs.cs:39-58, :124-127).
// The viewer keeps no body. Size is from 1 to 100 (PageOptions.cs:25, :37).
export type EndorsementListItem = LibraryEndorsement & { title: string | null };

function toEndorsementItem(value: unknown): EndorsementListItem | undefined {
  const endorsement = toEndorsement(value);
  if (endorsement === undefined || !isObject(value) || !isText(value.title ?? null)) return undefined;
  return { ...endorsement, title: (value.title ?? null) as string | null };
}

export function readEndorsementPage(api: ApiClient, schemeId: number, skip: number, size: number): Promise<ApiResult<ListPage<EndorsementListItem>>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readListPage(api, `/endorsements?Schemes=${schemeId}&Skip=${skip}&Size=${size}&SortBy=EndorsementLibId&SortDirection=ASC`, toEndorsementItem);
}

// One page of the document templates of a scheme, for the source viewer (slice 7 Task 19). The list item gives the id,
// the name, and the insurer (DocumentTemplatesApi/Models/DocumentTemplateListItem.cs:12-16), and no file link. Core
// gives 403 for the whole page when the user may not read one template (DocumentTemplateController.cs:58-65).
export function readTemplatePage(api: ApiClient, schemeId: number, skip: number, size: number): Promise<ApiResult<ListPage<DocumentTemplateItem>>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readListPage(api, `/documenttemplates?Schemes=${schemeId}&Skip=${skip}&Size=${size}&SortBy=DocumentTemplateId&SortDirection=ASC`, toTemplate);
}

// Every endorsement of the scheme's library, page by page, as the whole record, for the export. The list item holds the
// fields of the create body (EndorsementsApi/Models/EndorsementLibs.cs:39-58, :124-133). An item with no id is not kept,
// so the caller finds the difference between the items and the reported count.
export function getEndorsementRecords(
  api: ApiClient,
  schemeId: number,
  isCurrent: IsCurrent = () => true,
): Promise<PagedResult<Record<string, unknown>>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readEveryPage(
    api,
    {
      route: "/endorsements",
      filter: `Schemes=${schemeId}&`,
      collection: true,
      sortBy: "EndorsementLibId",
      toItem: (value) => (isObject(value) && isId(value.endorsementLibId) ? value : undefined),
      idOf: (item) => item.endorsementLibId as number,
    },
    isCurrent,
  );
}

// The body of POST /endorsements/: EndorsementLibsInput (EndorsementsApi/Models/EndorsementLibs.cs:39-58). Title is
// required, up to 4000. Body is required. Type is "Conditions" or "Memorandum" (:25-30). Identifier is required, up to
// 25. SchemeId and InsurerId are plain columns with no range check (:41-43, :70-71). The caller gives target ids.
export type EndorsementCreateBody = {
  schemeId: number;
  insurerId: number;
  title: string;
  body: string;
  type: "Conditions" | "Memorandum";
  identifier: string;
};

// POST /endorsements/: create one endorsement (CrudController.Post, EndorsementsController.cs:13-15). Core reads it
// again after the create (EndorsementsApi/BLL/EndorsementLibsService.cs:21-25). The 200 body is EndorsementLibs, with the
// new id in endorsementLibId (EndorsementLibs.cs:91-94). A scheme that is not an id, or an insurer that is not 0 or an
// id, sends nothing. Insurer 0 means any insurer.
export function createEndorsement(api: ApiClient, body: EndorsementCreateBody): Promise<CreateResult> {
  if (!isId(body.schemeId) || !isInsurerIdOrAny(body.insurerId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return postCreate(api, "/endorsements", body, "endorsementLibId");
}

// The read of one template for the export, slice 7 Task 13. Source: ../SchemeServe.Core at e4dafc793.
// 1. GET /documenttemplates/{id} with the session gives the record (DocumentTemplatesApi/Controllers/
//    DocumentTemplateController.cs:75-96, model DocumentTemplatesApi/Models/DocumentTemplate.cs:138-176). Core gives 404
//    for a missing template and 403 when the user may not read it (:82-94).
// 2. The record's fileUrl is a signed link to the file in Azure storage. Core sets it only when the file exists
//    (DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85). No route of DocumentTemplatesApi or FileUploadsApi gives
//    the bytes of a template file. So the browser fetches the link, as the experiment did
//    (ss-intent-assistant/public/client.js:586-616).
// The link is short-lived, so the file read follows the record read at once. The link is signed, so the file read sends
// no token and no cookie. It never follows a redirect. It goes only to the archive container of the storage account of
// the session's environment (TEMPLATE_FILE_ORIGINS in domain/environments.ts, from Core's settings), by an exact compare
// of the origin, with no user, password, or port. A wildcard of blob.core.windows.net would let a link to any storage
// account through. The link never goes in a result, a text, or a log.

export type TemplateFileResult = { ok: true; bytes: Uint8Array } | { ok: false; kind: "bad-link" | "network" } | { ok: false; kind: "http"; status: number };

// The link as a URL when Assist may fetch it, else undefined. The URL parser has already removed dot segments, so the
// path check sees the real container.
function templateFileUrl(link: unknown, environment: EnvironmentName): URL | undefined {
  if (typeof link !== "string") return undefined;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return undefined;
  if (url.origin !== TEMPLATE_FILE_ORIGINS[environment]) return undefined;
  if (!url.pathname.startsWith(TEMPLATE_FILE_PATH) || url.pathname.length <= TEMPLATE_FILE_PATH.length) return undefined;
  return url;
}

// GET the file of a signed template link, with no token, no cookie, no redirect, and no referrer. An abort of the signal gives
// "network". The caller knows that it stopped the read.
export async function readTemplateFile(send: FetchLike, link: unknown, environment: EnvironmentName, signal?: AbortSignal): Promise<TemplateFileResult> {
  const url = templateFileUrl(link, environment);
  if (url === undefined) return { ok: false, kind: "bad-link" };
  let response: Response;
  try {
    response = await send(url.href, { method: "GET", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", ...(signal ? { signal } : {}) });
  } catch {
    // The error text can hold the link, so it is not kept.
    return { ok: false, kind: "network" };
  }
  if (!response.ok) return { ok: false, kind: "http", status: response.status };
  try {
    return { ok: true, bytes: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return { ok: false, kind: "network" };
  }
}

export function documentTemplatePath(id: number): string {
  return `/documenttemplates/${id}`;
}

// The read of one template: the record and the file, or why Assist has no file (UnreadTemplate). A failure of the record
// read other than 403 and 404 goes to the caller. "stopped" means that the read is no longer current.
export type TemplateReadResult = { ok: true; data: TemplateRead | UnreadTemplate } | Extract<ApiResult, { ok: false }> | { ok: false; kind: "stopped" };

export async function readTemplate(
  api: ApiClient,
  send: FetchLike,
  id: number,
  environment: EnvironmentName,
  isCurrent: IsCurrent = () => true,
  // Stops the read of the file. The record is small, so its read ends, and isCurrent then drops it.
  signal?: AbortSignal,
): Promise<TemplateReadResult> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(documentTemplatePath(id));
  if (!result.ok) {
    if (result.kind === "http" && result.status === 404) return { ok: true, data: "not-found" };
    if (result.kind === "http" && result.status === 403) return { ok: true, data: "forbidden" };
    return result;
  }
  if (!isCurrent()) return { ok: false, kind: "stopped" };
  const record = result.data;
  if (!isObject(record) || record.documentTemplateId !== id || typeof record.fileExtension !== "string" || record.fileExtension === "") {
    return { ok: true, data: "unreadable" };
  }
  if (typeof record.fileUrl !== "string" || record.fileUrl.trim() === "") return { ok: true, data: "no-file" };
  const file = await readTemplateFile(send, record.fileUrl, environment, signal);
  if (!isCurrent()) return { ok: false, kind: "stopped" };
  if (!file.ok) return { ok: true, data: file.kind === "bad-link" ? "bad-link" : "file-unreadable" };
  // The record keeps no signed link, so the link does not stay in memory with the reads.
  const { fileUrl: _link, ...kept } = record;
  return { ok: true, data: { documentTemplateId: id, record: kept, file: { fileExtension: record.fileExtension, bytes: file.bytes } } };
}

// GET /endorsements/{id}: one endorsement, for the read-back and the resume of an import (slice 7 Task 10). Route:
// CrudController.GetSingle (BaseApi/Controllers/CrudController.cs:48-49) on EndorsementsController. A 404 means that the
// endorsement is not on the target.
export async function getEndorsement(api: ApiClient, id: number): Promise<ApiResult<Record<string, unknown>>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/endorsements/${id}`);
  if (!result.ok) return result;
  if (!isObject(result.data) || result.data.endorsementLibId !== id) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: result.data };
}

// The JSON Patch of an endorsement update, slice 10 Task 9: replace on title, body, or type only. It never names
// identifier, insurerId, or schemeId (spec Part A, "Endorsement update", point 1). The type is in endorsement-update.ts.
export type { EndorsementPatchOp };

const ENDORSEMENT_PATCH_PATHS: ReadonlySet<string> = new Set(["/title", "/body", "/type"]);

// PATCH /endorsements/{id}: the base CrudController.Patch with UpdateAuthorise (BaseApi/Controllers/CrudController.cs:
// 188-212). Core reads the endorsement, applies the patch, and writes the row (EndorsementsApi/BLL/
// EndorsementLibsService.cs:62-68, DAL/EndorsementLibsData.cs:67-71). The 200 body is the endorsement that Core reads
// again. The client sends the body as application/json (api.ts). Core puts the JSON Patch input formatter first
// (BaseApi/Startup.cs:116, :497-511). By the framework default that formatter takes application/json-patch+json only.
// The Newtonsoft JSON formatter (:324) takes application/json, and the patch type is a JsonPatchDocument<T>
// (BaseApi/Extensions/JsonPatchDocumentExtension.cs:17), so it should read the body. No probe proved it (slice 10
// probe 4). Nic's first use on a dev test scheme is the proof. The call reads the error text, so that the step can show
// Core's answer to the body or the media type.
// A patch with another operation or path, an empty patch, or an id that is not an id sends nothing.
export function patchEndorsement(api: ApiClient, id: number, ops: readonly EndorsementPatchOp[]): Promise<ErrorTextResult<unknown>> {
  if (!isId(id) || ops.length === 0) return Promise.resolve({ ok: false, kind: "bad-path" });
  for (const item of ops) {
    if (!isObject(item) || item.op !== "replace" || !ENDORSEMENT_PATCH_PATHS.has(item.path) || typeof item.value !== "string" || Object.keys(item).length !== 3) {
      return Promise.resolve({ ok: false, kind: "bad-path" });
    }
  }
  return api.patch(`/endorsements/${id}`, ops.map(({ op, path, value }) => ({ op, path, value })), { errorText: true });
}

const ENDORSEMENT_TOKEN_PATHS: ReadonlySet<string> = new Set(["/title", "/body"]);

// PATCH /endorsements/{id} for the tokens of a system id change, slice 15 Task 9: pairs of a test of the text before and
// a replace with the new text, on the title or the body. The route is the one of patchEndorsement above
// (BaseApi/Controllers/CrudController.cs:188-212, EndorsementsApi/BLL/EndorsementLibsService.cs:62-68). Title and Body
// are fields of EndorsementLibsInput (EndorsementsApi/Models/EndorsementLibs.cs:47, :50), so Core accepts both paths.
// A patch with another operation or path, an empty patch, or an id that is not an id sends nothing.
export function patchEndorsementTokens(api: ApiClient, id: number, ops: readonly TextPatchOp[]): Promise<ErrorTextResult<unknown>> {
  if (!isId(id) || !isTextPatch(ops, ENDORSEMENT_TOKEN_PATHS)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return api.patch(`/endorsements/${id}`, ops.map(({ op, path, value }) => ({ op, path, value })), { errorText: true });
}

// The template writes of an import, slice 7 Task 14. Source: ../SchemeServe.Core at e4dafc793. DTA is
// SchemeServe.DocumentTemplatesApi. Each one is a business write in WRITE_ROUTES, so canWrite refuses it on a
// read-only session and on an unknown base. The browser sends each one once, with the user's own token.

// The body of POST /documenttemplates/: DocumentTemplateInput (DTA/Models/DocumentTemplate.cs:60-102). Name is required,
// up to 200 (:65). Type is PDF, DOC, DOCX, or QSD (:44-50, :96), and sets the file extension of the template
// (DTA/BLL/DocumentTemplateTranslationService.cs:93-100). The caller gives target ids and leaves out every source id.
export type TemplateCreateBody = { schemeId: number; insurerId: number; name: string; type: string } & Record<string, unknown>;

// POST /documenttemplates/: create one template (DocumentTemplateController.cs:24-40). Core checks the access of the user
// to the scheme and the insurer, inserts the row, and reads it again (DTA/BLL/DocumentTemplateService.cs:40-55). The
// 200 body is DocumentTemplate (DTA/Models/DocumentTemplate.cs:133-186), with the new id in documentTemplateId. A
// scheme that is not an id, or an insurer that is not 0 or an id, sends nothing. Insurer 0 means any insurer.
export async function createDocumentTemplate(api: ApiClient, body: TemplateCreateBody): Promise<CreateResult> {
  if (!isId(body.schemeId) || !isInsurerIdOrAny(body.insurerId)) return { ok: false, kind: "bad-path" };
  const result = await postCreate(api, "/documenttemplates", body, "documentTemplateId");
  if (!result.ok) return result;
  // A new template has no file, so Core gives no signed link. Drop one all the same, so that it never stays in memory.
  const { fileUrl: _link, ...record } = result.data.record;
  return { ok: true, status: result.status, data: { id: result.data.id, record } };
}

export type TemplateUploadIds = { correlationId: string; messageId: string };

// POST /documenttemplates/{id}:uploaddocument: move the file of an upload to the template (DocumentTemplateController.cs:
// 125-160). The body is DocumentTemplateUpload (DTA/Models/DocumentTemplate.cs:188-194). Core reads the status row of
// the upload, refuses a file whose extension is not the extension of the template with 400 and deletes it, moves the
// file to the archive, adds 1 to the history of the template, and updates the row, all before it answers 202
// (DTA/BLL/DocumentTemplateService.cs:171-236). Assist keeps nothing of the 202 body.
export async function attachTemplateFile(api: ApiClient, id: number, upload: TemplateUploadIds): Promise<ApiResult<undefined> | SaveRefused> {
  if (!isId(id) || !REQUEST_ID.test(upload.correlationId) || !REQUEST_ID.test(upload.messageId)) return { ok: false, kind: "bad-path" };
  const result = await api.post(`/documenttemplates/${id}:uploaddocument`, { fileUploadCorrelationId: upload.correlationId, fileUploadMessageId: upload.messageId }, { errorBody: true });
  if (result.ok) return { ok: true, status: result.status, data: undefined };
  if (result.kind === "bad-request") return { ok: false, kind: "invalid", status: 400, issues: saveIssuesOf(result.body) };
  return result;
}

// One template for the read-back of an import: the record without the signed link, and whether Core gave one. Core
// gives fileUrl only when the file of the current history is in storage (DTA/DAL/DocumentTemplateData.cs:81-85). So
// fileStored proves that the file exists, and Assist never fetches the link here.
export type TemplateRecord = { record: Record<string, unknown>; fileStored: boolean };

export async function getTemplateRecord(api: ApiClient, id: number): Promise<ApiResult<TemplateRecord>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(documentTemplatePath(id));
  if (!result.ok) return result;
  if (!isObject(result.data) || result.data.documentTemplateId !== id) return { ok: false, kind: "bad-json", status: result.status };
  const { fileUrl, ...record } = result.data;
  return { ok: true, status: result.status, data: { record, fileStored: typeof fileUrl === "string" && fileUrl.trim() !== "" } };
}
