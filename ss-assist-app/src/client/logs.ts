import type { CoreRecord } from "../domain/usage/core-record";
import { fromArdenRow, rowTime, USAGE_PATH_PREFIX } from "../domain/usage/arden-record";
import type { UsageEvent } from "../domain/usage/event";
import { MAX_ID } from "./allowlist";
import type { ApiClient, ApiResult } from "./api";
import { MAX_PAGE_SIZE } from "./paged-list";

// The Arden search of the usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page).
// Source: ../SchemeServe.Core at 8274e3ec7. POST /logs/search/adm searches the records and writes nothing. Core allows
// it only for an AdmSuperUser (SchemeServe.LogsApi/Controllers/ArdenQueryController.cs:37-50).
const SEARCH_PATH = "/logs/search/adm";

// The number of job ids in one Core search. Each Core record comes with its logged bodies, so a group is small.
export const JOB_GROUP_SIZE = 20;

// The first and the last UTC day of a search, as yyyy-MM-dd. The search includes both days.
export type LogPeriod = { from: string; to: string };

export type Hours = { from: number; to: number };

export type UsageQuery = LogPeriod & { siteId?: number };
export type CoreQuery = LogPeriod & { jobIds: readonly string[] };

// A search that did not give each row of its total. "empty-page": a page had no rows before the total.
// "repeated-row": a page had a row that an earlier page gave. "total-mismatch": the total changed between two pages, or
// Core gave more rows than the total. received counts the rows that came, with the rows that do not match.
// "not-read": Core gave a server fault for these hours, also after the split of the period into smaller searches.
// hours names the UTC hours of a search that is shorter than a day. The hour to is not in the search.
// jobIds names the group of a Core search.
export type LogGap = LogPeriod & {
  reason: "empty-page" | "repeated-row" | "total-mismatch" | "not-read";
  hours?: Hours;
  received: number;
  total: number;
  jobIds?: string[];
};

// The read is complete only when gaps is empty. unmatched counts the rows that do not have the shape of T. They are not
// in rows.
export type LogRead<T> = { ok: true; rows: T[]; unmatched: number; gaps: LogGap[] };

// "bad-query": the query is not valid, so the client sent nothing. "stopped": the caller no longer needs the rows.
// A failure of one call fails the whole read. No failure holds a part of a reply.
export type LogFailure = Extract<ApiResult, { ok: false }> | { ok: false; kind: "bad-query" } | { ok: false; kind: "stopped" };

export type LogResult<T> = LogRead<T> | LogFailure;

// A filter of the search. The names are those of ColumnKey and Operator (LogsApi/Models/ArdenLogSearch.cs:47-84).
// Core takes a GUID as text and a site as a number (:121-147). Several Equals filters on one column match any of the
// values (LogsApi/DAL/ArdenDb.cs:496-498).
type Filter =
  | { Key: "RequestPath"; Operator: "StartsWith" | "NotContains"; Value: string }
  | { Key: "SiteId"; Operator: "Equals"; Value: number }
  | { Key: "CorrelationId"; Operator: "Equals"; Value: string };

const DAY_MS = 86_400_000;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isGuid(value: unknown): value is string {
  return typeof value === "string" && GUID.test(value);
}

// The start of a real UTC day in milliseconds, or undefined.
function dayStart(day: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = Date.parse(`${day}T00:00:00.000Z`);
  return !Number.isNaN(time) && dayOf(time) === day ? time : undefined;
}

function dayOf(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function daysOf({ from, to }: LogPeriod): string[] | undefined {
  const first = dayStart(from);
  const last = dayStart(to);
  if (first === undefined || last === undefined || first > last) return undefined;
  const days: string[] = [];
  for (let time = first; time <= last; time += DAY_MS) days.push(dayOf(time));
  return days;
}

// The PagedList of Core (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20), in camelCase.
function toPage(data: unknown): { items: unknown[]; total: number } | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const total = data.totalItemCount;
  return isWhole(total) && total >= 0 ? { items: data.items, total } : undefined;
}

// The key of a row in Arden is its start and its message id (LogsApi/Models/ArdenLogDb.cs:10-13). A row without them has
// no key, so the read cannot see that it came twice.
function keyOf(row: unknown): string | undefined {
  return isObject(row) && typeof row.startDate === "string" && typeof row.messageId === "string"
    ? `${row.startDate} ${row.messageId}`
    : undefined;
}

// The part of a period that one search reads.
type SearchWindow = LogPeriod & { hours?: Hours };

const hourText = (hour: number): string => String(hour).padStart(2, "0");

const SPLIT_HOURS = 6;

// The smaller searches that replace a search with a server fault: a period gives its days, a day gives 4 parts of 6
// hours, and a part gives its hours. One hour gives nothing.
function splitWindow({ from, to, hours }: SearchWindow): SearchWindow[] {
  if (from !== to) return (daysOf({ from, to }) ?? []).map((day) => ({ from: day, to: day }));
  const { from: first, to: end } = hours ?? { from: 0, to: 24 };
  const step = end - first > SPLIT_HOURS ? SPLIT_HOURS : 1;
  if (end - first <= 1) return [];
  return Array.from({ length: (end - first) / step }, (_, index) => ({ from, to, hours: { from: first + index * step, to: first + (index + 1) * step } }));
}

// Core reads the log table of the whole platform with a text match on the path, and it has no page limit
// (LogsApi/DAL/ArdenDb.cs:149-172). So a busy day can end in a 500, and a smaller search can still pass.
export function isServerFault(failure: { kind: string; status?: number }): boolean {
  return failure.kind === "http" && failure.status !== undefined && failure.status >= 500;
}

// With no search that passed, this number of failed hours ends the read, so that a fault of Core gives few calls.
const MOST_FAILED_HOURS = 2;

// Reads a window. After a server fault it reads the smaller parts of the window. An hour that fails is a gap, and the
// read goes on. It gives a failure, or undefined.
async function readWindow<T>(
  search: (window: SearchWindow, part: LogRead<T>) => Promise<LogFailure | undefined>,
  window: SearchWindow,
  read: LogRead<T>,
  progress = { passed: false, failed: 0 },
): Promise<LogFailure | undefined> {
  // The rows of a search that fails on a later page do not count, because the smaller searches read them again.
  const part: LogRead<T> = { ok: true, rows: [], unmatched: 0, gaps: [] };
  const failure = await search(window, part);
  if (failure === undefined) {
    progress.passed = true;
    for (const row of part.rows) read.rows.push(row);
    read.unmatched += part.unmatched;
    read.gaps.push(...part.gaps);
    return undefined;
  }
  if (!isServerFault(failure)) return failure;
  const smaller = splitWindow(window);
  if (smaller.length === 0) {
    progress.failed += 1;
    if (!progress.passed && progress.failed >= MOST_FAILED_HOURS) return failure;
    read.gaps.push({ ...window, reason: "not-read", received: 0, total: 0 });
    return undefined;
  }
  for (const next of smaller) {
    const stopped = await readWindow(search, next, read, progress);
    if (stopped !== undefined) return stopped;
  }
  return undefined;
}

// Reads one search to its end and adds its rows to read. It gives a failure, or undefined.
// Core has no LIMIT today, so the first reply holds every row and Skip and Size have no effect (LogsApi/DAL/ArdenDb.cs:
// 149-172). When Core pages again, the loop reads on with Skip until it has the total.
// The loop ends: the total stays the same, and each page after the first adds a row or stops the loop.
async function readSearch<T>(
  api: ApiClient,
  period: SearchWindow,
  filters: readonly Filter[],
  toRow: (row: unknown) => T | null,
  isCurrent: () => boolean,
  read: LogRead<T>,
): Promise<LogFailure | undefined> {
  const seen = new Set<string>();
  let received = 0;
  let firstTotal: number | undefined;
  for (;;) {
    if (!isCurrent()) return { ok: false, kind: "stopped" };
    const body = {
      // Core reads both limits as inclusive (LogsApi/DAL/LogsSql.cs:103-104). Postgres keeps microseconds.
      StartDate: `${period.from}T${hourText(period.hours?.from ?? 0)}:00:00.000Z`,
      EndDate: `${period.to}T${hourText((period.hours?.to ?? 24) - 1)}:59:59.999999Z`,
      Filters: filters,
      Skip: received,
      Size: MAX_PAGE_SIZE,
      // The oldest row comes first, so a new row does not move the rows of the next page.
      SortDirection: "ASC",
    };
    let result = await api.post(SEARCH_PATH, body);
    // The client got a new token after a 401, but it never sends a POST again, because a write may have landed. This
    // route writes nothing, so the same search goes once more. A second 401 is a failure.
    if (!result.ok && result.kind === "unauthorized-after-send") {
      if (!isCurrent()) return { ok: false, kind: "stopped" };
      result = await api.post(SEARCH_PATH, body);
    }
    if (!result.ok) return result;
    const page = toPage(result.data);
    if (page === undefined) return { ok: false, kind: "bad-json", status: result.status };

    const gap = (reason: LogGap["reason"], total: number): undefined => {
      read.gaps.push({ ...period, reason, received, total });
    };
    // The total is a column of the first row, so an empty page gives a total of 0 (LogsApi/DAL/ArdenDb.cs:168-169).
    if (page.items.length === 0 && firstTotal !== undefined) return gap("empty-page", firstTotal);

    let repeated = false;
    for (const row of page.items) {
      const key = keyOf(row);
      if (key !== undefined && seen.has(key)) {
        repeated = true;
        continue;
      }
      if (key !== undefined) seen.add(key);
      received += 1;
      const value = toRow(row);
      if (value === null) read.unmatched += 1;
      else read.rows.push(value);
    }
    if (repeated) return gap("repeated-row", page.total);
    if (received > page.total || (firstTotal !== undefined && page.total !== firstTotal)) return gap("total-mismatch", page.total);
    if (received === page.total) return undefined;
    firstTotal = page.total;
  }
}

// The usage events of a period, and of one site when siteId is given. It reads one day for each call, so that one reply
// stays small. After a server fault it reads smaller parts of the day. isCurrent is false when the caller no longer needs the rows. The read checks it before each call.
export async function searchUsage(api: ApiClient, query: UsageQuery, isCurrent: () => boolean = () => true): Promise<LogResult<UsageEvent>> {
  const { siteId } = query;
  const days = daysOf(query);
  if (days === undefined) return { ok: false, kind: "bad-query" };
  if (siteId !== undefined && (!isWhole(siteId) || siteId < 1 || siteId > MAX_ID)) return { ok: false, kind: "bad-query" };
  const filters: Filter[] = [{ Key: "RequestPath", Operator: "StartsWith", Value: USAGE_PATH_PREFIX }];
  if (siteId !== undefined) filters.push({ Key: "SiteId", Operator: "Equals", Value: siteId });

  const read: LogRead<UsageEvent> = { ok: true, rows: [], unmatched: 0, gaps: [] };
  for (const day of days) {
    const failure = await readWindow((window, part) => readSearch(api, window, filters, fromArdenRow, isCurrent, part), { from: day, to: day }, read);
    if (failure !== undefined) return failure;
  }
  return read;
}

// The Core records of the SchemeServe calls of the given jobs. One search reads the whole period for a group of jobs.
// The reply holds the logged headers and bodies of each call. toCoreRecord keeps none of them.
export async function searchCoreRecords(api: ApiClient, query: CoreQuery, isCurrent: () => boolean = () => true): Promise<LogResult<CoreRecord>> {
  const { from, to } = query;
  if (daysOf(query) === undefined || !query.jobIds.every(isGuid)) return { ok: false, kind: "bad-query" };
  const jobIds = [...new Set(query.jobIds.map((id) => id.toLowerCase()))];

  const read: LogRead<CoreRecord> = { ok: true, rows: [], unmatched: 0, gaps: [] };
  // An empty list gives no search. A search with no CorrelationId filter would give the records of every caller.
  for (let start = 0; start < jobIds.length; start += JOB_GROUP_SIZE) {
    const group = jobIds.slice(start, start + JOB_GROUP_SIZE);
    const filters: Filter[] = [
      ...group.map((id): Filter => ({ Key: "CorrelationId", Operator: "Equals", Value: id })),
      { Key: "RequestPath", Operator: "NotContains", Value: USAGE_PATH_PREFIX },
    ];
    const gapsBefore = read.gaps.length;
    const failure = await readWindow((window, part) => readSearch(api, window, filters, toCoreRecord, isCurrent, part), { from, to }, read);
    if (failure !== undefined) return failure;
    for (const gap of read.gaps.slice(gapsBefore)) gap.jobIds = group;
  }
  return read;
}

// A search row (LogsApi/Models/ArdenLogOutput.cs:8-52) with only the fields of CoreRecord, or null. The status row of a
// background task has no method (LogsApi/DAL/LogsSql.cs:49-62), so it gives null.
function toCoreRecord(row: unknown): CoreRecord | null {
  if (!isObject(row)) return null;
  const { messageId, correlationId, siteId, userId, requestMethod: method, requestPath, responseStatusCode: statusCode } = row;
  if (!isGuid(messageId) || !isGuid(correlationId) || !isWhole(siteId) || !isWhole(userId) || !isWhole(statusCode)) return null;
  if (typeof method !== "string" || method === "" || typeof requestPath !== "string") return null;
  const startedAt = rowTime(row.startDate);
  const endedAt = rowTime(row.endDate);
  if (startedAt === undefined || endedAt === undefined) return null;
  // A query string can hold client data, so the record never keeps one.
  const [path = ""] = requestPath.split("?", 1);
  return { messageId, correlationId, siteId, userId, method, path, statusCode, startedAt, endedAt };
}
