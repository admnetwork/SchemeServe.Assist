import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { CLIENT_SEARCH_PAGE_SIZE, listClientCaseRecords, searchClients } from "../../client/clients";
import { StaleSessionError, type Session } from "../../client/session";
import type { ClientRow } from "../../domain/case/clients";
import type { CaseRecordRow } from "../../domain/case/record-list";
import type { Source } from "../../domain/proposal";
import { failureReason, plural } from "../text";
import { CASE_LIST_TEXT, caseListFailure } from "./case-list-words";

// The Client name tab of the find panel (slice 4 Task 5, artboard C02): one page of clients that match a part of a name,
// and the first page of the case records of the picked client.
// The search text and the client names stay in React state only. They never go into a Source, the conversation,
// a log line, or browser storage. A Source holds counts, and the path with the client id. It never holds the search text.

export const CLIENT_SEARCH_SOURCE_ID = "client-search";
export const CLIENT_RECORDS_SOURCE_ID = "client-case-records";
// The path that the Source of the search shows. The search text is not kept.
export const CLIENT_SEARCH_SOURCE_PATH = `/clients/?search=(not kept)&Size=${CLIENT_SEARCH_PAGE_SIZE}&Skip=0`;

export const CLIENT_SEARCH_TEXT = {
  searchSource: "Client search",
  recordsSource: "Case records of the picked client",
  blank: "Type part of a client name.",
  failed: "Assist could not search the clients.",
  forbidden:
    "Assist could not search the clients. SchemeServe returned status 403: a client of the list may belong to another site. Type more of the name.",
  more: "More clients match. Type more of the name.",
  recordsFailed: "Assist could not read the case records of this client.",
} as const;

export type ClientRecords =
  | { kind: "reading" }
  | { kind: "failed"; text: string; forbidden: boolean }
  | {
      kind: "listed";
      rows: CaseRecordRow[];
      // totalItemCount: the count of the records of the client.
      total: number;
      // The items that SchemeServe sent and Assist could not read.
      problems: number;
      path: string;
      readAt: string;
    };

// query is the trimmed search text. It stays in React state.
export type ClientSearchResult =
  | { kind: "none" }
  | { kind: "blank" }
  | { kind: "reading"; query: string }
  | { kind: "failed"; query: string; text: string; forbidden: boolean }
  | {
      kind: "listed";
      query: string;
      clients: ClientRow[];
      // totalItemCount: the count of every client that matches.
      total: number;
      problems: number;
      // True when more clients match than the page holds.
      more: boolean;
      readAt: string;
    };

// revision is the session revision of the state. A state of another session is not shown.
export type ClientSearchState = {
  revision: number;
  search: ClientSearchResult;
  picked: { client: ClientRow; records: ClientRecords } | null;
};

// The name of a client for the person. A client with no name shows its title, first name, and surname.
// The case summary uses it for the client of the open case too.
export function clientName(client: Pick<ClientRow, "clientId" | "name" | "title" | "firstname" | "surname">): string {
  const name = client.name?.trim() ?? "";
  if (name !== "") return name;
  const parts = [client.title, client.firstname, client.surname].map((part) => part?.trim() ?? "").filter((part) => part !== "");
  return parts.length > 0 ? parts.join(" ") : `Client ${client.clientId}`;
}

// The records of the client that SchemeServe did not send on the first page.
export function unreadClientRecords(records: Extract<ClientRecords, { kind: "listed" }>): number {
  return Math.max(0, records.total - records.rows.length - records.problems);
}

// The Sources and the not-read lines of the search and of the picked client. Counts and the client id only.
export function clientSearchContext(state: ClientSearchState, environment: Source["environment"]): { sources: Source[]; notRead: string[] } {
  const sources: Source[] = [];
  const notRead: string[] = [];
  const { search, picked } = state;
  if (search.kind === "listed") {
    sources.push({
      id: CLIENT_SEARCH_SOURCE_ID,
      name: CLIENT_SEARCH_TEXT.searchSource,
      environment,
      path: CLIENT_SEARCH_SOURCE_PATH,
      readAt: search.readAt,
      size: { clients: search.clients.length, "matching clients": search.total },
    });
    if (search.problems > 0) notRead.push(`Assist cannot show ${plural(search.problems, "client", "clients")} of the search.`);
    if (search.more) notRead.push(CLIENT_SEARCH_TEXT.more);
  }
  if (picked && picked.records.kind === "listed") {
    const records = picked.records;
    sources.push({
      id: CLIENT_RECORDS_SOURCE_ID,
      name: CLIENT_SEARCH_TEXT.recordsSource,
      environment,
      path: records.path,
      readAt: records.readAt,
      size: { "case records": records.rows.length, "matching case records": records.total },
    });
    if (records.problems > 0) notRead.push(`Assist cannot show ${plural(records.problems, "case record", "case records")} of the client.`);
    const left = unreadClientRecords(records);
    if (left > 0) notRead.push(`${plural(left, "case record", "case records")} of the client not read. Assist reads the first ${CLIENT_SEARCH_PAGE_SIZE} only.`);
  }
  return { sources, notRead };
}

function emptyState(revision: number): ClientSearchState {
  return { revision, search: { kind: "none" }, picked: null };
}

type ClientSearchOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The usage job that the search belongs to. Absent for a search that is not part of a job.
  jobId?: string;
};

export function useClientSearch({ session, fetch, onSessionEnded, jobId }: ClientSearchOptions) {
  const api = useMemo(() => createApiClient(session, { fetch, jobId }), [session, fetch, jobId]);
  const revision = session.identity.revision;
  // React state only.
  const [state, setState] = useState<ClientSearchState>(() => emptyState(revision));
  const stateRef = useRef(state);
  const change = useCallback((next: ClientSearchState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const latestSearch = useRef(0);
  const latestPick = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latestSearch.current += 1;
      latestPick.current += 1;
    };
  }, []);

  // The state of the current session only.
  const current = useCallback(
    () => (stateRef.current.revision === session.identity.revision ? stateRef.current : emptyState(session.identity.revision)),
    [session],
  );

  // A search replaces the list and the picked client. Only the reply to the last search gives a state. client is the
  // client of the usage job of a request in words. It gives true when the search failed.
  const search = useCallback(
    async (text: string, client: ApiClient = api): Promise<boolean> => {
      const query = text.trim();
      const now = current();
      // Blank text sends no call. Core gives every client for an empty search.
      if (query === "") {
        latestSearch.current += 1;
        latestPick.current += 1;
        change({ ...now, search: { kind: "blank" }, picked: null });
        return false;
      }
      // A 403 is shown once. The same search does not go again.
      if (now.search.kind === "failed" && now.search.forbidden && now.search.query === query) return false;
      // A read of the same text is in progress. A second press sends no second call.
      if (now.search.kind === "reading" && now.search.query === query) return false;
      const request = ++latestSearch.current;
      latestPick.current += 1;
      change({ ...now, search: { kind: "reading", query }, picked: null });
      const isCurrent = () => mounted.current && request === latestSearch.current && session.current() === session.identity;

      let result: Awaited<ReturnType<typeof searchClients>> | { ok: false; kind: "unexpected" };
      try {
        result = await searchClients(client, query);
      } catch (error) {
        if (error instanceof StaleSessionError) return false;
        result = { ok: false, kind: "unexpected" };
      }
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
        if (mounted.current) endedRef.current();
        return false;
      }
      if (!isCurrent()) return false;
      const base = stateRef.current;
      if (!result.ok) {
        const forbidden = result.kind === "http" && result.status === 403;
        const reason =
          result.kind === "unexpected"
            ? CASE_LIST_TEXT.unexpected
            : forbidden
              ? CLIENT_SEARCH_TEXT.forbidden
              : failureReason(CLIENT_SEARCH_TEXT.failed, result.kind, result.status);
        change({ ...base, search: { kind: "failed", query, text: reason, forbidden }, picked: null });
        return true;
      }
      const { page, problems, more } = result.data;
      change({
        ...base,
        search: {
          kind: "listed",
          query,
          clients: page.items,
          total: page.totalItemCount,
          problems: problems.length,
          more,
          readAt: new Date().toISOString(),
        },
        picked: null,
      });
      return false;
    },
    [api, session, change, current],
  );

  // A pick reads the first page of the records of the client. Only the reply to the last pick gives a state.
  const pick = useCallback(
    async (client: ClientRow) => {
      const now = current();
      // The records of the picked client stay. A 403 is shown once and not read again.
      const same = now.picked?.client.clientId === client.clientId ? now.picked.records : undefined;
      if (same && (same.kind !== "failed" || same.forbidden)) return;
      const request = ++latestPick.current;
      change({ ...now, picked: { client, records: { kind: "reading" } } });
      const isCurrent = () => mounted.current && request === latestPick.current && session.current() === session.identity;

      let result: Awaited<ReturnType<typeof listClientCaseRecords>> | { ok: false; kind: "unexpected" };
      try {
        result = await listClientCaseRecords(api, client.clientId);
      } catch (error) {
        if (error instanceof StaleSessionError) return;
        result = { ok: false, kind: "unexpected" };
      }
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
        if (mounted.current) endedRef.current();
        return;
      }
      if (!isCurrent()) return;
      const base = stateRef.current;
      if (!result.ok) {
        const forbidden = result.kind === "http" && result.status === 403;
        const text =
          result.kind === "unexpected" ? CASE_LIST_TEXT.unexpected : caseListFailure(CLIENT_SEARCH_TEXT.recordsFailed, result.kind, result.status);
        change({ ...base, picked: { client, records: { kind: "failed", text, forbidden } } });
        return;
      }
      const { page, problems, path } = result.data;
      change({
        ...base,
        picked: {
          client,
          records: {
            kind: "listed",
            rows: page.items,
            total: page.totalItemCount,
            problems: problems.length,
            path,
            readAt: new Date().toISOString(),
          },
        },
      });
    },
    [api, session, change, current],
  );

  const shown = state.revision === revision ? state : emptyState(revision);
  const onSearch = useCallback((text: string) => void search(text), [search]);
  const onPick = useCallback((client: ClientRow) => void pick(client), [pick]);
  return { state: shown, search: onSearch, searchFor: search, pick: onPick };
}
