import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import { loggedFetch } from "../../client/session-log";
import { pacedReads, type ReadQueue } from "../../client/retry";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { EnvironmentName } from "../../domain/environments";
import type { Source, SourceRecord } from "../../domain/proposal";

// Task 9af: the reader of the source viewers. The page gives its session, so each read goes to the API base of that
// session with the token of that session. A source of another environment is not read.
// queue paces the reads of many records by id: one GET at a time, with the wait and the retry after a 429 of
// src/client/retry.ts. The page has one queue for each session, so the pause after a 429 stays for the next read.
// send reads the file of a document template from its signed link (src/client/library.ts, readTemplate). The log of a request keeps
// no part of the link.
export type SourceReader = {
  api: ApiClient;
  send: FetchLike;
  queue: ReadQueue;
  environment: EnvironmentName;
  onSessionEnded: () => void;
};

const SourceReaderContext = createContext<SourceReader | null>(null);

export function SourceReaderProvider({
  session,
  fetch,
  onSessionEnded,
  children,
}: {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  children: ReactNode;
}) {
  const environment = session.identity.environment;
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const queue = useMemo(() => pacedReads(api), [api]);
  const send = useMemo(() => loggedFetch(session, fetch), [session, fetch]);
  const reader = useMemo<SourceReader>(() => ({ api, send, queue, environment, onSessionEnded }), [api, send, queue, environment, onSessionEnded]);
  return <SourceReaderContext.Provider value={reader}>{children}</SourceReaderContext.Provider>;
}

// The reader of the page, or null when the page gives none. With no reader, no source can open.
export function useSourceReader(): SourceReader | null {
  return useContext(SourceReaderContext);
}

// Slice 7 Task 19: with a scheme open, a rules card has the Rules control that opens the rules view of that scheme.
// The page gives the scheme id of the open scheme and the open function. Undefined when no scheme is open. disabled is
// true while a loop or a Confirm runs, so the control shows off.
export type RulesControl = { schemeId: number; open: () => void; disabled?: boolean };

const RulesControlContext = createContext<RulesControl | undefined>(undefined);

export function RulesControlProvider({ value, children }: { value: RulesControl | undefined; children: ReactNode }) {
  return <RulesControlContext.Provider value={value}>{children}</RulesControlContext.Provider>;
}

export function useRulesControl(): RulesControl | undefined {
  return useContext(RulesControlContext);
}

// The viewer of a source, from its path. Task 9af of slice 5 gave one lookup read by its id and the lookup list of the
// account. Task 19 of slice 7 adds each source of scheme configuration in every loop:
// - a question set of a scheme ("saved" or "published") or by its id;
// - the insurers of a scheme, of the account, or each insurer that a loop read by id;
// - the rules, the endorsement library, and the document templates of a scheme;
// - the lookups or the templates that a job read by id, from the records of the source.
// A path such as "/datalookups/{id}" sums up many reads. With no records, it has no viewer.
export type SourceViewerKind =
  | { kind: "lookup"; id: number }
  | { kind: "lookup-list" }
  | { kind: "lookups"; lookups: SourceRecord[] }
  | { kind: "question-set"; schemeId: number; version: "saved" | "published" }
  | { kind: "question-set"; questionSetId: number }
  | { kind: "insurers"; schemeId: number | null }
  | { kind: "insurers-by-id"; insurers: SourceRecord[] }
  | { kind: "rules"; schemeId: number }
  | { kind: "endorsements"; schemeId: number }
  | { kind: "templates"; schemeId: number }
  | { kind: "templates-by-id"; templates: SourceRecord[] }
  // Slice 7 Task 21: the documents on a case, from the card "Documents on the case".
  | { kind: "case-documents"; caseId: number };

// The kinds whose card has Show only in debug (Nic, 2026-12-02).
export const DEBUG_ONLY_KINDS: ReadonlySet<SourceViewerKind["kind"]> = new Set(["templates", "templates-by-id"]);

// Each pattern takes a whole path. A scheme filter is one id only.
const PATHS: readonly [RegExp, (match: RegExpExecArray) => SourceViewerKind][] = [
  [/^\/datalookups\/(\d+)$/, (match) => ({ kind: "lookup", id: Number(match[1]) })],
  [/^\/datalookups\/?$/, () => ({ kind: "lookup-list" })],
  // The allowlist refuses a GET of any other version under questionsets/scheme/ (src/client/allowlist.ts).
  [/^\/questionsets\/scheme\/(\d+)\/(saved|published)$/, (match) => ({ kind: "question-set", schemeId: Number(match[1]), version: match[2] as "saved" | "published" })],
  [/^\/questionsets\/(\d+)$/, (match) => ({ kind: "question-set", questionSetId: Number(match[1]) })],
  [/^\/insurers\/?\?schemes=(\d+)$/i, (match) => ({ kind: "insurers", schemeId: Number(match[1]) })],
  [/^\/insurers\/?$/, () => ({ kind: "insurers", schemeId: null })],
  [/^\/rules\/?\?schemes=(\d+)$/i, (match) => ({ kind: "rules", schemeId: Number(match[1]) })],
  [/^\/endorsements\/?\?schemes=(\d+)$/i, (match) => ({ kind: "endorsements", schemeId: Number(match[1]) })],
  [/^\/documenttemplates\/?\?schemes=(\d+)$/i, (match) => ({ kind: "templates", schemeId: Number(match[1]) })],
  // Slice 7 Task 21: the path of caseDocumentsPath (src/client/documents.ts). The case id has no leading zero.
  [/^\/documents\/\?Cases=([1-9]\d*)$/, (match) => ({ kind: "case-documents", caseId: Number(match[1]) })],
];

// The paths of many reads by id. The records of the source name each read.
const RECORD_PATHS: readonly [RegExp, (records: SourceRecord[]) => SourceViewerKind][] = [
  [/^\/datalookups\/\{id\}(\?Size=1)?$/, (records) => ({ kind: "lookups", lookups: records })],
  [/^\/insurers\/\{id\}$/, (records) => ({ kind: "insurers-by-id", insurers: records })],
  [/^\/documenttemplates\/\{id\}$/, (records) => ({ kind: "templates-by-id", templates: records })],
];

// The fields of a source that a viewer needs. A Source satisfies it. Slice 7 Task 20: a card of the open scheme that the
// Load stage did not read gives only these fields, so it has no read time and no size.
export type ViewableSource = Pick<Source, "name" | "environment" | "path" | "records">;

export function viewerOf(source: ViewableSource): SourceViewerKind | undefined {
  for (const [pattern, kind] of PATHS) {
    const match = pattern.exec(source.path);
    if (match) return kind(match);
  }
  if (source.records === undefined) return undefined;
  for (const [pattern, kind] of RECORD_PATHS) {
    if (pattern.test(source.path)) return kind(source.records);
  }
  return undefined;
}
