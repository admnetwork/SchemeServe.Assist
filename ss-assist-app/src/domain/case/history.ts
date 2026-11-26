import { caseRecordRow, type CaseRecordRow } from "./record-list";
import { readPage, type ParsedPage } from "./read";

// latest is the newest record of the case. It is null when Assist cannot be sure of it:
// a record did not parse, or the case has more records than this page.
export type ParsedHistory = ParsedPage<CaseRecordRow> & { latest: CaseRecordRow | null };

// Checks one page of GET /cases/{id}/history (CA/Controllers/CasesController.cs:102-127). It never throws.
// Core returns the records oldest first although the page says "DESC", so the parser sorts them by
// caseRecordId, newest first. A first page of a longer history holds the oldest records, not the latest.
export function parseCaseHistory(json: unknown): ParsedHistory {
  const parsed = readPage(json, caseRecordRow, "caseRecordId");
  if (!parsed.page) return { ...parsed, latest: null };
  const items = [...parsed.page.items].sort((a, b) => b.caseRecordId - a.caseRecordId);
  const whole = parsed.problems.length === 0 && parsed.page.totalItemCount === items.length;
  return { page: { ...parsed.page, items }, latest: whole ? (items[0] ?? null) : null, problems: parsed.problems };
}
