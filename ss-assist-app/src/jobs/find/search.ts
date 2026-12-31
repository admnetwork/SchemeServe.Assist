import { listAgents } from "../../client/agents";
import type { ApiClient, ApiFailureKind, ApiResult } from "../../client/api";
import type { CaseRecordListPage } from "../../client/cases";
import { searchClients } from "../../client/clients";
import { listFoundRecords, type RecordFilter } from "../../client/find-cases";
import { findSchemes, schemeIdOf, type SchemeListItem } from "../../client/schemes";
import type { CaseRecordRow } from "../../domain/case/record-list";
import { caseListFailure } from "../case/case-list-words";
import { CLIENT_SEARCH_TEXT, clientName } from "../case/useClientSearch";
import { failureReason, plural } from "../text";
import type { FindKind } from "./kinds";

// One search of "Open or find": one text and one kind of result (slice 19 Task 30). The page and the chat use it.
// Core has no route that finds a case by a name. So a search by the name of a client or of an agent has two reads: the clients
// or the agents with that name, and then the case records of all of them.
// The names and the text stay in memory with the caller.

export const FIND_TEXT = {
  noAccess: (id: number) => `You do not have access to scheme ${id}.`,
  schemeFailed: "Assist could not read the schemes.",
  recordsFailed: "Assist could not read the case records.",
  agentsFailed: "Assist could not search the agents.",
  moreSchemes: "Showing 100 of more. Type more of the name.",
  moreClients: CLIENT_SEARCH_TEXT.more,
  moreAgents: "More agents match. Type more of the name.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

// One case. row is the newest record that the search found.
export type FoundCase = {
  row: CaseRecordRow;
  // The count of the records of the case that the search found.
  records: number;
  // The client or the agent with the name.
  name?: string;
};

export type Listed = { kind: "listed"; schemes: readonly SchemeListItem[]; cases: readonly FoundCase[]; notes: readonly string[]; more: boolean };
export type Failed = { kind: "failed"; text: string; canRetry: boolean };
export type FindGroup = { kind: "reading" } | Listed | Failed;
export type FindOutcome = Listed | Failed | { kind: "session-ended" };

type Failure = Extract<ApiResult<never>, { ok: false }>;

// A 403 is a refusal. The same read gives the same answer, so it has no "Try again".
function failed(failure: Failure, words: (kind: ApiFailureKind, status: number | undefined) => string): FindOutcome {
  if (failure.kind === "session-ended" || failure.kind === "signed-out") return { kind: "session-ended" };
  return { kind: "failed", text: words(failure.kind, failure.status), canRetry: !isRefused(failure.kind, failure.status) };
}

const isRefused = (kind: ApiFailureKind, status: number | undefined) => kind === "http" && status === 403;

async function findScheme(api: ApiClient, text: string): Promise<FindOutcome> {
  const result = await findSchemes(api, text);
  if (!result.ok) {
    const id = schemeIdOf(text);
    // Core refuses a scheme of another account with 403 (SchemesController.cs:74).
    return failed(result, (kind, status) => (id !== undefined && isRefused(kind, status) ? FIND_TEXT.noAccess(id) : failureReason(FIND_TEXT.schemeFailed, kind, status)));
  }
  const { items, full } = result.data;
  return { kind: "listed", schemes: items, cases: [], notes: full ? [FIND_TEXT.moreSchemes] : [], more: full };
}

// The list has one row for each record. A person looks for a case, so each case has one row.
export function casesOf(rows: readonly CaseRecordRow[], nameOf: (row: CaseRecordRow) => string | undefined = () => undefined): FoundCase[] {
  const found = new Map<number, FoundCase>();
  for (const row of rows) {
    const before = found.get(row.caseId);
    const newest = before === undefined || row.caseRecordId > before.row.caseRecordId ? row : before.row;
    found.set(row.caseId, { row: newest, records: (before?.records ?? 0) + 1, name: nameOf(newest) });
  }
  return [...found.values()];
}

function listedCases({ page, problems }: CaseRecordListPage, notes: readonly string[], isPart: boolean, nameOf?: (row: CaseRecordRow) => string | undefined): Listed {
  const isMore = page.totalItemCount > page.items.length + problems.length;
  return {
    kind: "listed",
    schemes: [],
    cases: casesOf(page.items, nameOf),
    notes: [
      ...notes,
      ...(isMore ? [`Assist read the newest ${plural(page.items.length, "case record", "case records")} of ${page.totalItemCount}.`] : []),
      ...(problems.length > 0 ? [`Assist cannot show ${plural(problems.length, "case record", "case records")}.`] : []),
    ],
    more: isMore || isPart,
  };
}

async function findRecords(api: ApiClient, filter: RecordFilter, ids: readonly number[], notes: readonly string[] = [], isPart = false, nameOf?: (row: CaseRecordRow) => string | undefined): Promise<FindOutcome> {
  const result = await listFoundRecords(api, filter, ids);
  if (!result.ok) return failed(result, (kind, status) => caseListFailure(FIND_TEXT.recordsFailed, kind, status));
  return listedCases(result.data, notes, isPart, nameOf);
}

const NONE: Listed = { kind: "listed", schemes: [], cases: [], notes: [], more: false };

async function findByClient(api: ApiClient, text: string): Promise<FindOutcome> {
  const result = await searchClients(api, text);
  if (!result.ok) {
    return failed(result, (kind, status) => (isRefused(kind, status) ? CLIENT_SEARCH_TEXT.forbidden : failureReason(CLIENT_SEARCH_TEXT.failed, kind, status)));
  }
  const { page, problems, more } = result.data;
  const notes = [...(more ? [FIND_TEXT.moreClients] : []), ...(problems.length > 0 ? [`Assist cannot show ${plural(problems.length, "client", "clients")}.`] : [])];
  if (page.items.length === 0) return { ...NONE, notes, more };
  const names = new Map(page.items.map((client) => [client.clientId, clientName(client)]));
  const found = await findRecords(api, "Clients", [...names.keys()], notes, more, (row) => names.get(row.clientId));
  return withNoCase(found, names.size, "client", "clients");
}

async function findByAgent(api: ApiClient, text: string): Promise<FindOutcome> {
  const result = await listAgents(api, text);
  if (!result.ok) return failed(result, (kind, status) => failureReason(FIND_TEXT.agentsFailed, kind, status));
  const { agents, more } = result.data;
  const notes = more ? [FIND_TEXT.moreAgents] : [];
  if (agents.length === 0) return NONE;
  const names = new Map(agents.map(({ agentId, name }) => [agentId, name.trim() || `Agent ${agentId}`]));
  const found = await findRecords(api, "Agents", [...names.keys()], notes, more, (row) => (row.agentId === undefined ? undefined : names.get(row.agentId)));
  return withNoCase(found, names.size, "agent", "agents");
}

// A name can match with no case behind it. That is not the same as "no name matches".
function withNoCase(found: FindOutcome, count: number, one: string, many: string): FindOutcome {
  if (found.kind !== "listed" || found.cases.length > 0 || found.more) return found;
  return { ...found, notes: [...found.notes, `${plural(count, one, many)} with this name, and no case that you can see.`] };
}

export function findOne(api: ApiClient, kind: FindKind, text: string): Promise<FindOutcome> {
  const query = text.trim();
  // kindsOf gives "case" and "record" for a whole number only. With no id, listFoundRecords sends no call.
  const ids = [schemeIdOf(query)].filter((id) => id !== undefined);
  switch (kind) {
    case "scheme":
      return findScheme(api, query);
    case "case":
      return findRecords(api, "Cases", ids);
    case "record":
      return findRecords(api, "CaseRecords", ids);
    case "client":
      return findByClient(api, query);
    case "agent":
      return findByAgent(api, query);
  }
}
