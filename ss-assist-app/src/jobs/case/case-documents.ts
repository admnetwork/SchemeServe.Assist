import { caseDocumentsPath } from "../../client/documents";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";

export const CASE_DOCUMENTS_TITLE = "Documents on the case";

// The source of the card. It is not a read: readAt is empty and the card does not show it. It holds the case id in its
// path only, and no document data.
export function caseDocumentsSource(caseId: number, environment: EnvironmentName): Source {
  return { id: "case-documents", name: CASE_DOCUMENTS_TITLE, environment, path: caseDocumentsPath(caseId), readAt: "", size: {} };
}
