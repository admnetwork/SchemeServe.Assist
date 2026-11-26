import { caseRecordRow, type CaseRecordRow } from "./record-list";
import { readPage, type ParsedPage } from "./read";

// Checks one page of GET /cases/{id}/history (CA/Controllers/CasesController.cs:102-127). It never throws.
// Core returns the records oldest first although the page says "DESC", so the parser sorts them by
// caseRecordId, newest first. The first item is the latest record of the case.
export function parseCaseHistory(json: unknown): ParsedPage<CaseRecordRow> {
  const parsed = readPage(json, caseRecordRow, "caseRecordId");
  if (!parsed.page) return parsed;
  const items = [...parsed.page.items].sort((a, b) => b.caseRecordId - a.caseRecordId);
  return { page: { ...parsed.page, items }, problems: parsed.problems };
}
