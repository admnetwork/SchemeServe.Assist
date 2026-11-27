import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { CASE_LIST_PAGE_SIZE, listCaseRecords, type CaseListFilter, type CaseListStatus } from "../../client/cases";
import { StaleSessionError, type Session } from "../../client/session";
import type { CaseRecordRow } from "../../domain/case/record-list";
import type { CaseDateType, CaseType } from "../../domain/case/statuses";
import type { Source } from "../../domain/proposal";
import { failureReason, plural } from "../text";

// The case records of the open scheme for the find panel, one page of 100 at a time.
// The rows stay in React state only. Nothing here writes to browser storage.
// The Source holds the path, the time, and the counts. The path holds the filter values, which are not case data.
// It never holds a record value.

export const CASE_LIST_SOURCE_ID = "case-record-list";

export const CASE_LIST_TEXT = {
  sourceName: "Case records of the scheme",
  failed: "Assist could not read the case records of this scheme.",
  moreFailed: "Assist could not read the next page of case records.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

// The filters as the controls hold them. "" is no filter. from and to are dates as YYYY-MM-DD, or "".
export type CaseListFilters = {
  status: CaseListStatus | "";
  type: CaseType | "";
  dateType: CaseDateType;
  from: string;
  to: string;
};

// With no DateType, Core uses CreatedDate (CA/Models/CasesSearch.cs:11). The control starts there too.
export const NO_FILTERS: CaseListFilters = { status: "", type: "", dateType: "CreatedDate", from: "", to: "" };

export type CaseListPage =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "failed"; text: string };

export type CaseListState =
  | { kind: "none" }
  | { kind: "reading"; key: string }
  | { kind: "failed"; key: string; text: string }
  | {
      kind: "listed";
      key: string;
      rows: CaseRecordRow[];
      // totalItemCount of the last page: the count of the records that match the filters.
      total: number;
      // The items that SchemeServe sent and Assist could not read.
      problems: number;
      // The count of the items that SchemeServe sent, read or not. The next page starts here.
      sent: number;
      // True when the last page was empty. Then no next page is offered.
      ended: boolean;
      path: string;
      readAt: string;
      next: CaseListPage;
    };

// The reason of a failed read of the list. Core gives 403 for the whole list when the user may not read one item
// (BaseApi/Controllers/CrudController.cs:116-127). So the text says "may".
export function caseListFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: a record of the list may belong to another site.`;
  return failureReason(base, kind, status);
}

function toFilter(schemeId: number, filters: CaseListFilters): CaseListFilter {
  const filter: CaseListFilter = { schemeId };
  if (filters.status !== "") filter.status = filters.status;
  if (filters.type !== "") filter.type = filters.type;
  if (filters.from !== "" || filters.to !== "") filter.dateType = filters.dateType;
  if (filters.from !== "") filter.from = filters.from;
  if (filters.to !== "") filter.to = filters.to;
  return filter;
}

// The Source and the not-read lines of a listed state. Counts only.
export function caseListContext(state: CaseListState, environment: Source["environment"]): { sources: Source[]; notRead: string[] } {
  if (state.kind !== "listed") return { sources: [], notRead: [] };
  const source: Source = {
    id: CASE_LIST_SOURCE_ID,
    name: CASE_LIST_TEXT.sourceName,
    environment,
    path: state.path,
    readAt: state.readAt,
    size: { "case records": state.rows.length, "matching case records": state.total },
  };
  const notRead: string[] = [];
  if (state.problems > 0) notRead.push(`Assist cannot show ${plural(state.problems, "case record", "case records")} of the list.`);
  const left = unreadCount(state);
  if (left > 0) {
    notRead.push(`${plural(left, "matching case record", "matching case records")} not read yet. The list reads ${CASE_LIST_PAGE_SIZE} at a time.`);
  }
  return { sources: [source], notRead };
}

// The records that match and that the list did not read yet.
export function unreadCount(state: Extract<CaseListState, { kind: "listed" }>): number {
  return state.ended ? 0 : Math.max(0, state.total - state.sent);
}

type CaseListOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The open scheme. With none, nothing is read.
  schemeId: number | undefined;
  // True while the find panel shows. The list reads only then.
  active: boolean;
};

export function useCaseList({ session, fetch, onSessionEnded, schemeId, active }: CaseListOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // React state only.
  const [filters, setFilters] = useState<CaseListFilters>(NO_FILTERS);
  const [state, setState] = useState<CaseListState>({ kind: "none" });
  const stateRef = useRef<CaseListState>(state);
  const change = useCallback((next: CaseListState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  // A list belongs to one session and one query. A date type with no date changes no query, so it reads nothing.
  const filter = useMemo(() => (schemeId === undefined ? null : toFilter(schemeId, filters)), [schemeId, filters]);
  const key = filter === null ? null : `${session.identity.revision}:${JSON.stringify(filter)}`;

  // Only the last read gives a state. A reply to an earlier read is dropped.
  const read = useCallback(
    async (readKey: string, readFilter: CaseListFilter, skip: number) => {
      const request = ++latest.current;
      const before = stateRef.current;
      const append = skip > 0 && before.kind === "listed" && before.key === readKey;
      if (append) change({ ...before, next: { kind: "reading" } });
      else change({ kind: "reading", key: readKey });
      const current = () => mounted.current && request === latest.current && session.current() === session.identity;

      let result: Awaited<ReturnType<typeof listCaseRecords>> | { ok: false; kind: "unexpected" };
      try {
        result = await listCaseRecords(api, readFilter, skip);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        if (error instanceof StaleSessionError) return;
        result = { ok: false, kind: "unexpected" };
      }
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
        if (mounted.current) endedRef.current();
        return;
      }
      if (!current()) return;
      const now = stateRef.current;
      if (!result.ok) {
        const base = append ? CASE_LIST_TEXT.moreFailed : CASE_LIST_TEXT.failed;
        const text = result.kind === "unexpected" ? CASE_LIST_TEXT.unexpected : caseListFailure(base, result.kind, result.status);
        // A failed read is shown once. The list does not read it again by itself.
        if (append && now.kind === "listed") change({ ...now, next: { kind: "failed", text } });
        else change({ kind: "failed", key: readKey, text });
        return;
      }
      const { page, problems, path } = result.data;
      const sentNow = page.items.length + problems.length;
      const readAt = new Date().toISOString();
      if (append && now.kind === "listed") {
        // A record that a page shift sent again shows once.
        const shown = new Set(now.rows.map((row) => row.caseRecordId));
        const rows = [...now.rows, ...page.items.filter((row) => !shown.has(row.caseRecordId))];
        change({
          ...now,
          rows,
          total: page.totalItemCount,
          problems: now.problems + problems.length,
          sent: now.sent + sentNow,
          ended: sentNow === 0,
          path,
          readAt,
          next: { kind: "idle" },
        });
        return;
      }
      change({
        kind: "listed",
        key: readKey,
        rows: page.items,
        total: page.totalItemCount,
        problems: problems.length,
        sent: sentNow,
        ended: sentNow === 0,
        path,
        readAt,
        next: { kind: "idle" },
      });
    },
    [api, session, change],
  );

  // The first page reads when the find panel shows, and again when a filter changes.
  // A list or a failure for the same key stays. So a 403 is not read again.
  useEffect(() => {
    if (!active || key === null || filter === null) return;
    const now = stateRef.current;
    if (now.kind !== "none" && now.key === key) return;
    void read(key, filter, 0);
  }, [active, key, filter, read]);

  // "Read the next 100".
  const readNext = useCallback(() => {
    const now = stateRef.current;
    if (key === null || filter === null || now.kind !== "listed" || now.key !== key || now.next.kind === "reading") return;
    if (unreadCount(now) === 0) return;
    void read(key, filter, now.sent);
  }, [key, filter, read]);

  const setFilter = useCallback((partial: Partial<CaseListFilters>) => setFilters((current) => ({ ...current, ...partial })), []);
  const clearFilters = useCallback(() => setFilters(NO_FILTERS), []);

  // The state of the current key only. A list of another scheme or other filters is not shown.
  const shown: CaseListState = state.kind !== "none" && state.key === key ? state : { kind: "none" };
  return { filters, setFilter, clearFilters, state: shown, readNext };
}
