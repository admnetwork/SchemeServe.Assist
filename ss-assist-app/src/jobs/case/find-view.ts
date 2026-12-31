import { CASE_LIST_PAGE_SIZE, CASE_LIST_STATUSES, type CaseListStatus } from "../../client/cases";
import type { CaseRecordRow } from "../../domain/case/record-list";
import type { Source } from "../../domain/proposal";

// The parts of the find panel that each UI reads: its tabs, the records of each case, and what it did not read.
// The views take the page size and the statuses of the list from here, because a view does not import from src/client.

export { CASE_LIST_PAGE_SIZE, CASE_LIST_STATUSES, type CaseListStatus };

export type FindTab = "scheme" | "client" | "case";

// The count of the records of each case in a list, so that a case with several records says so.
export function recordsPerCase(rows: readonly CaseRecordRow[]): Map<number, number> {
  const perCase = new Map<number, number>();
  for (const row of rows) perCase.set(row.caseId, (perCase.get(row.caseId) ?? 0) + 1);
  return perCase;
}

const NO_CASE = "No case is open, so no answers or referrals were read.";

// What the find read. scheme is the open scheme, if any. list is the page of case records and its not-read lines, from
// caseListContext.
export type FindReads = { scheme?: object; list: { sources: Source[]; notRead: string[] }; caseOpen: boolean };

export function findNotRead({ scheme, list, caseOpen }: FindReads): string[] {
  return scheme && !caseOpen ? [...list.notRead, NO_CASE] : list.notRead;
}

// The counts of the Context rail of the find panel, from the same rows that Context shows.
export function findContextCounts(reads: FindReads): { sources: number; notRead: number } {
  return { sources: (reads.scheme ? 1 : 0) + reads.list.sources.length, notRead: findNotRead(reads).length };
}
