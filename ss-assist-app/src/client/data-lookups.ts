import type { DataLookup } from "../domain/change/lookups";
import { rowsWith } from "../domain/ingest/lookup-row";
import { NOTES_COLUMNS, notesLookupName, type NotesTable } from "../domain/notes/table";
import type { ApiClient, ApiResult, ErrorTextResult } from "./api";
import { REQUEST_ID } from "../domain/quote/quote-answers";
import type { UploadIds } from "./documents";
import { postCreate, type CreateResult } from "./write-issues";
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

// The largest page of rows that Core gives. DataLookupsApi/Models/DataLookupPageOptions.cs:9.
export const LOOKUP_ROWS_PAGE_SIZE = 250000;

// One lookup as the export keeps it: the fields of the create body, DataLookupInput (DataLookup.cs:16-34).
// Each column is DbColumnData (position, name, dataType) and each row is Row (rowNumber, items), as Core sent them
// (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/DbColumnData.cs:7-13, DataLookupsApi/Models/Row.cs:5-14).
export type DataLookupRecord = {
  dataLookupId: number;
  displayName: string;
  organiseDirectory: string | null;
  columns: unknown[];
  rows: unknown[];
};

export type DataLookupRecordResult =
  | ApiResult<DataLookupRecord>
  // The pages do not join to the row count that Core gives.
  | { ok: false; kind: "incomplete"; status: number }
  // The caller no longer needs the rows, so the read sent no further page.
  | { ok: false; kind: "stopped" }
  // The read took more than one page, and two rows have the same first value, or a row has no first value. See
  // readDataLookup.
  | { ok: false; kind: "unstable-order"; status: number }
  | { ok: false; kind: "bad-id" };

function isRowShape(value: unknown): boolean {
  return isObject(value) && Number.isInteger(value.rowNumber) && Array.isArray(value.items);
}

function isColumnShape(value: unknown): boolean {
  return isObject(value) && Number.isInteger(value.position) && (typeof value.name === "string" || value.name === null);
}

// True when each row has a first item that is text, and no two rows have the same first item.
function eachFirstValueOnce(rows: readonly unknown[]): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = isObject(row) && Array.isArray(row.items) ? row.items[0] : undefined;
    if (typeof key !== "string" || seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// Read every row of one data lookup, page by page, with GET only. Route: DataLookupsController.cs:105-131.
// With paging arguments, Core reads the rows at offset Skip, up to Size rows, and gives the count of all rows
// (DataLookupDb.cs:166-176). Skip is a row offset. Size is up to 250,000. With no query and more rows than that, Core
// gives 400 (DataLookupService.cs:145-149), so the export always sends Skip and Size. Core's default direction is DESC
// (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:50), so the read asks for ASC.
// Each page must hold the rows that the count leaves, up to the page size. A count that changes between pages, a short
// page, or a page that is too long gives "incomplete".
//
// The order of the rows between pages. Core orders the page by the OrderBy column when the lookup has one, else by
// RowNumber (DataLookupDb.cs:143-150). RowNumber is ROW_NUMBER() OVER(ORDER BY (SELECT 0)) (DataLookupDb.cs:170), which
// has no defined order. OrderBy is a column that can be null and need not be unique (DataLookupDb.cs:480-482). The SortBy
// option cannot choose a column: Core takes it only when it is empty and also names a column, which never happens
// (DataLookupDb.cs:138-141). So no query option gives a stable order, and two pages can give one row twice and miss
// another. The first column is the primary key of the lookup table: Core creates the table with it NOT NULL and makes
// it the clustered primary key (DataLookupData.cs:56-57, :69-70, DataLookupDb.cs:476-478, :510-515). Core writes the
// items of a row in column order (DataLookupDb.cs:253-268, GetTableColumns orders by ORDINAL_POSITION). So when the
// read takes more than one page, each row must have its own first value, as text. With the row count, that proves that
// the read holds each row once. Else the read gives "unstable-order". One page is one query, so it is not checked.
export async function readDataLookup(
  api: ApiClient,
  id: number,
  isCurrent: () => boolean = () => true,
  pageSize: number = LOOKUP_ROWS_PAGE_SIZE,
): Promise<DataLookupRecordResult> {
  if (!isId(id)) return { ok: false, kind: "bad-id" };
  const rows: unknown[] = [];
  let first: Omit<DataLookupRecord, "rows"> | undefined;
  let total: number | undefined;
  for (;;) {
    if (first !== undefined && !isCurrent()) return { ok: false, kind: "stopped" };
    const result = await api.get(`/datalookups/${id}?Skip=${rows.length}&Size=${pageSize}&SortDirection=ASC`);
    if (!result.ok) return result;
    const { status, data } = result;
    const badJson = { ok: false, kind: "bad-json", status } as const;
    if (!isObject(data) || data.dataLookupId !== id || !Array.isArray(data.rows) || !Array.isArray(data.columns)) return badJson;
    const displayName = data.displayName ?? "";
    const organiseDirectory = data.organiseDirectory ?? null;
    if (typeof displayName !== "string" || (organiseDirectory !== null && typeof organiseDirectory !== "string")) return badJson;
    if (!data.rows.every(isRowShape) || !data.columns.every(isColumnShape)) return badJson;
    const rowCount = data.rowCount ?? 0;
    if (typeof rowCount !== "number" || !Number.isInteger(rowCount) || rowCount < 0) return badJson;
    const incomplete = { ok: false, kind: "incomplete", status } as const;
    if (total !== undefined && rowCount !== total) return incomplete;
    total = rowCount;
    if (data.rows.length !== Math.min(pageSize, total - rows.length)) return incomplete;
    first ??= { dataLookupId: id, displayName, organiseDirectory, columns: data.columns };
    // One push for each row. A spread of a full page into push() passes too many arguments and throws RangeError.
    for (const row of data.rows) rows.push(row);
    if (rows.length >= total) {
      if (rows.length > pageSize && !eachFirstValueOnce(rows)) return { ok: false, kind: "unstable-order", status };
      return { ok: true, status, data: { ...first, rows } };
    }
  }
}

// The columns of one data lookup, with one GET of one row. Slice 7 Task 7: the mapping review checks that a target lookup
// with the name of a reference-only lookup has the same columns. Route: DataLookupsController.cs:105-131. A Size from 1
// is allowed (DataLookupsApi/Models/DataLookupPageOptions.cs:14). Each column is DbColumnData (position, name, dataType),
// as Core sent it (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/DbColumnData.cs:7-13). The row is not kept.
export async function readDataLookupColumns(api: ApiClient, id: number): Promise<ApiResult<unknown[]> | { ok: false; kind: "bad-id" }> {
  if (!isId(id)) return { ok: false, kind: "bad-id" };
  const result = await api.get(`/datalookups/${id}?Skip=0&Size=1&SortDirection=ASC`);
  if (!result.ok) return result;
  const { status, data } = result;
  if (!isObject(data) || data.dataLookupId !== id || !Array.isArray(data.columns) || !data.columns.every(isColumnShape)) {
    return { ok: false, kind: "bad-json", status };
  }
  return { ok: true, status, data: data.columns };
}

// The body of POST /datalookups/: DataLookupInput (DataLookupsApi/Models/DataLookup.cs:16-34). DisplayName is required.
// Columns is a list of DbColumnData and Rows a list of Row, the same shapes as DataLookupRecord. Core reads each one
// from a JSON array (OrderedList is an ICollection, SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/OrderedList.cs:7).
export type DataLookupCreateBody = Omit<DataLookupRecord, "dataLookupId">;

// POST /datalookups/: create a lookup of the user's account, with its columns and rows in one body
// (CrudController.Post, DataLookupsController.cs:21-23). Core refuses a column name with "]" and an empty DisplayName
// with 400 before the create (DataLookupsApi/BLL/DataLookupService.cs:97-107). The 200 body is DataLookup, with the new
// id in dataLookupId (DataLookup.cs:60-70) and every row.
// Core reads the lookup again with no paging options (DataLookupService.cs:109-111). For more than 250,000 rows, that
// read throws BadRequestException after the create (DataLookupService.cs:145-149). So a 400 with the message
// "More than 250000 rows. Please include paging arguments" means that the lookup may exist on the target. The caller
// must read back by name before it creates the lookup again.
export function createDataLookup(api: ApiClient, body: DataLookupCreateBody): Promise<CreateResult> {
  return postCreate(api, "/datalookups", body, "dataLookupId");
}

// The body of the replace of a notes lookup: the same shape as DataLookupCreateBody, with the notes table.
export type NotesLookupBody = Pick<DataLookupCreateBody, "displayName" | "organiseDirectory"> & Readonly<{ columns: readonly NotesTable["columns"][number][]; rows: NotesTable["rows"] }>;

// PUT /datalookups/{id}, slice 13 Task 27: replace the whole notes lookup of a scheme. Core at 8274e3ec7:
// - DataLookupsController.cs:283-315 takes a DataLookupInput and answers with the lookup that it reads again.
// - Replace takes the name, the directory, the columns, and the rows of the body (DataLookupService.cs:150-169). A null
//   directory keeps the old one (SchemeServe.BaseApi/Extensions/ObjectExtension.cs:66-71).
// - The write has no version check and no transaction. Core first writes the record and the file (DataLookupData.cs:62-71).
//   Then it fills a new table, makes the key, drops the old table, and renames the new one (DataLookupDb.cs:399-444).
//   So a duplicate key gives 400 and the old rows stay. A failure between the drop and the rename loses the table.
// - Core drops a row with too few cells, with no error (DataLookupDb.cs:355-365). So a body with such a row is not sent.
// This function sends only the name of the notes lookup of the given scheme, with the columns of the notes. It cannot tell
// what the id names. saveNote in src/ui/notes/save-note.ts reads the lookup first, compares each cell
// after it, and is the only caller. A write is never sent twice (api.ts).
// addLookupValue below sends the same PUT for another lookup.
export async function replaceNotesLookup(api: ApiClient, id: number, schemeId: number, body: NotesLookupBody): Promise<ErrorTextResult<unknown>> {
  const { displayName, organiseDirectory, columns, rows } = body;
  const isNotes = isId(schemeId) && displayName === notesLookupName(schemeId) && JSON.stringify(columns) === JSON.stringify(NOTES_COLUMNS) && rows.every(({ items }) => items.length === NOTES_COLUMNS.length);
  if (!isId(id) || !isNotes) return { ok: false, kind: "bad-path" };
  return putLookup(api, id, { displayName, organiseDirectory, columns, rows });
}

// The one place that sends the PUT. It is private, so each caller goes through a function that checks the body.
const putLookup = (api: ApiClient, id: number, body: { displayName: string; organiseDirectory: string | null; columns: readonly unknown[]; rows: readonly unknown[] }): Promise<ErrorTextResult<unknown>> =>
  api.put(`/datalookups/${id}`, body, { errorText: true });

// The same PUT, to add one value to a lookup that a question takes its options from (docs/specs/idea/add-lookup-row.md).
// before is the lookup from readDataLookup. The body is that lookup with one more row, and rowsWith makes it, so a caller
// cannot send another change. saveLookupRow in src/jobs/submission/add-lookup-row.ts reads the lookup just before, compares each
// value after, and is the only caller.
export async function addLookupValue(api: ApiClient, before: DataLookupRecord, value: string): Promise<ErrorTextResult<unknown>> {
  const { dataLookupId: id, displayName, organiseDirectory, columns } = before;
  const rows = rowsWith(before, value);
  if (!isId(id) || displayName.trim() === "" || rows === undefined) return { ok: false, kind: "bad-path" };
  return putLookup(api, id, { displayName, organiseDirectory, columns, rows });
}

// Slice 10 Task 10: a lookup whose create body is over this size goes through the file route: the upload of the body
// as a file (uploadFile in documents.ts), then createDataLookupFromFile. DataLookupsApi sets no request size limit, so
// the server default of about 30 MB applies. FileUploadsApi raises it (FileUploadsApi/Startup.cs:33-41). A body at or
// under the limit goes to POST /datalookups/.
export const LOOKUP_POST_MAX_BYTES = 25 * 1024 * 1024;

// The time limit of the upload of a lookup file. A file of more than 25 MB can take longer than WRITE_TIMEOUT_MS
// (api.ts) on a slow link.
export const LOOKUP_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

// The create body as the bytes that a request sends: the UTF-8 bytes of its JSON text. The file route uploads these
// bytes, so the file is the same body that POST /datalookups/ would get.
export function lookupBodyBytes(body: DataLookupCreateBody): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(body));
}

// The start of Core's message when the status of the upload is not Complete after its 10 checks
// (DataLookupsApi/BLL/DataLookupService.cs:30, :49-73). Core throws it before it reads the file, so no lookup exists.
export const NOT_FINISHED_MESSAGE = "File hasn't finished uploading yet";
// The sends of one create from a file at most, the first one included.
export const FROMFILE_TRIES = 5;
// The wait before each new send after the not-finished 400. Core's 10 checks have no wait between them.
export const FROMFILE_WAIT_MS = 3000;

// Every send got the not-finished 400. No lookup exists.
export type NotFinished = { ok: false; kind: "not-finished"; tries: number };

export type FromFileOptions = {
  tries?: number;
  waitMs?: number;
  // The wait itself. Tests give one that records the time.
  wait?: (ms: number) => Promise<void>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// POST /datalookups/fromfile: create a lookup from an uploaded file (DataLookupsController.cs:34-55). The body is
// DataLookupUploadFile, with both ids required (DataLookupsApi/Models/DataLookup.cs:106-112). Core reads the file with
// System.Text.Json, with names in any case and enums as strings, as a DataLookupInput, then runs the normal create
// (DataLookupService.cs:75-95). So the 200 body and the 400s of the create are those of createDataLookup.
// The retry rule: only the not-finished 400 gets a new send, after a fixed wait, up to `tries` sends. Core gives it before
// the create, so a new send cannot make a second lookup. Any other failure is never sent again.
export async function createDataLookupFromFile(api: ApiClient, upload: UploadIds, options: FromFileOptions = {}): Promise<CreateResult | NotFinished> {
  const { tries = FROMFILE_TRIES, waitMs = FROMFILE_WAIT_MS, wait = sleep } = options;
  if (!REQUEST_ID.test(upload.correlationId) || !REQUEST_ID.test(upload.messageId)) return { ok: false, kind: "bad-path" };
  const body = { fileUploadCorrelationId: upload.correlationId, fileUploadMessageId: upload.messageId };
  for (let send = 1; ; send += 1) {
    const result = await postCreate(api, "/datalookups/fromfile", body, "dataLookupId", { collection: false });
    if (result.ok || result.kind !== "invalid" || !result.issues.some(({ message }) => message.startsWith(NOT_FINISHED_MESSAGE))) return result;
    if (send >= tries) return { ok: false, kind: "not-finished", tries: send };
    await wait(waitMs);
  }
}

// The lookups of the account whose name holds the text, page by page, for the import (slice 7 Task 10): the read by name
// before and after a create. Core's search is DisplayName LIKE %text% (DataLookupsController.cs:57-58,
// DataLookupsApi/DAL/DataLookupDb.cs:63, :95). The caller keeps the exact names. In LIKE, "[" starts a set of
// characters, so a name with "[" can fail to match itself. For such a name the read takes every lookup of the account.
export function findDataLookups(api: ApiClient, text: string, isCurrent?: () => boolean): Promise<DataLookupsResult> {
  const search = encodeURIComponent(text.includes("[") ? "" : text).replace(/[!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
  return readAllPages(api, {
    path: (skip) => `/datalookups?search=${search}&Skip=${skip}&Size=${LOOKUP_PAGE_SIZE}&SortBy=DataLookupId&SortDirection=ASC`,
    toItem: toLookup,
    idOf: (lookup) => lookup.dataLookupId,
    isCurrent,
  });
}

// The name, the columns, and the row count of one lookup, with one GET of one row, for the read-back of an import
// (slice 7 Task 10). Route: DataLookupsController.cs:105-131. Core gives the count of all rows with any page
// (DataLookupDb.cs:166-176), and leaves it out when it is 0 (DataLookup.cs:76-77). A 404 means that the lookup is not on
// the target.
export type DataLookupSummary = { dataLookupId: number; displayName: string; columns: unknown[]; rowCount: number };

export async function readDataLookupSummary(api: ApiClient, id: number): Promise<ApiResult<DataLookupSummary> | { ok: false; kind: "bad-id" }> {
  if (!isId(id)) return { ok: false, kind: "bad-id" };
  const result = await api.get(`/datalookups/${id}?Skip=0&Size=1&SortDirection=ASC`);
  if (!result.ok) return result;
  const { status, data } = result;
  if (!isObject(data) || data.dataLookupId !== id || !Array.isArray(data.columns) || !data.columns.every(isColumnShape)) return { ok: false, kind: "bad-json", status };
  const displayName = data.displayName ?? "";
  const rowCount = data.rowCount ?? 0;
  if (typeof displayName !== "string" || typeof rowCount !== "number" || !Number.isInteger(rowCount) || rowCount < 0) return { ok: false, kind: "bad-json", status };
  return { ok: true, status, data: { dataLookupId: id, displayName, columns: data.columns, rowCount } };
}

// Task 9af: the source viewers of the Context panel read one page at a time, on demand. A lookup can be very large, so
// the viewer never reads a whole lookup and keeps only the pages that it shows.
// The size of one viewer page. Core takes a Size from 1 to 250,000 (DataLookupsApi/Models/DataLookupPageOptions.cs:9,
// :14). With no query string, Core sends up to 100,000 rows (DataLookupPageOptions.cs:10, DataLookupsController.cs:117-120),
// so each read sends Skip and Size.
export const VIEW_PAGE_SIZE = 50;

// One page of one lookup for the viewer. columns are the column names in position order. rowCount is the count of all
// rows of the lookup (DataLookup.cs:77). Each row is its items in column order, as text or null.
export type LookupPage = { dataLookupId: number; displayName: string; columns: string[]; rows: (string | null)[][]; rowCount: number };

// The name of each column in position order. A column with no name shows its position.
function columnNames(columns: readonly unknown[]): string[] {
  return columns
    .filter(isObject)
    .map((column) => ({ position: column.position as number, name: column.name }))
    .sort((a, b) => a.position - b.position)
    .map(({ position, name }) => (typeof name === "string" && name.trim() !== "" ? name : `Column ${position}`));
}

// One page of the rows of one lookup, with GET only. Route: DataLookupsController.cs:105-131. With Skip and Size, Core
// reads up to Size rows at offset Skip and gives the count of all rows (DataLookupDb.cs:166-176). Core orders the page
// by the OrderBy column or by a ROW_NUMBER with no defined order (DataLookupDb.cs:143-170), so two pages can give one row
// twice and miss another. The viewer says so.
export async function readLookupPage(
  api: ApiClient,
  id: number,
  skip: number,
  size: number = VIEW_PAGE_SIZE,
): Promise<ApiResult<LookupPage> | { ok: false; kind: "bad-id" }> {
  if (!isId(id)) return { ok: false, kind: "bad-id" };
  const result = await api.get(`/datalookups/${id}?Skip=${skip}&Size=${size}&SortDirection=ASC`);
  if (!result.ok) return result;
  const { status, data } = result;
  const badJson = { ok: false, kind: "bad-json", status } as const;
  if (!isObject(data) || data.dataLookupId !== id || !Array.isArray(data.rows) || !Array.isArray(data.columns)) return badJson;
  if (!data.columns.every(isColumnShape)) return badJson;
  const displayName = data.displayName ?? "";
  const rowCount = data.rowCount ?? 0;
  if (typeof displayName !== "string" || typeof rowCount !== "number" || !Number.isInteger(rowCount) || rowCount < 0) return badJson;
  const rows: (string | null)[][] = [];
  for (const value of data.rows) {
    const row = toRow(value);
    if (row === undefined) return badJson;
    rows.push(row);
  }
  return { ok: true, status, data: { dataLookupId: id, displayName, columns: columnNames(data.columns), rows, rowCount } };
}

// One page of the lookup list of the account, for the viewer: ids and names only. Route: DataLookupsController.cs:57-58,
// a PagedList (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20), ascending by id as in
// listDataLookups.
export type LookupListPage = { items: DataLookup[]; total: number };

export async function readLookupListPage(api: ApiClient, skip: number, size: number = VIEW_PAGE_SIZE): Promise<ApiResult<LookupListPage>> {
  const result = await api.get(`/datalookups?Skip=${skip}&Size=${size}&SortBy=DataLookupId&SortDirection=ASC`, { collection: true });
  if (!result.ok) return result;
  const { status, data } = result;
  const badJson = { ok: false, kind: "bad-json", status } as const;
  if (!isObject(data) || !Array.isArray(data.items)) return badJson;
  const total = data.totalItemCount;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return badJson;
  const items: DataLookup[] = [];
  for (const value of data.items) {
    const lookup = toLookup(value);
    if (lookup === undefined) return badJson;
    items.push(lookup);
  }
  return { ok: true, status, data: { items, total } };
}
