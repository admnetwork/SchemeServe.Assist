import { caseDocumentsPath } from "../../client/documents";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { CaseSourceIcon } from "../icons";
import { SourceShow } from "../parts/SourceRow";
import { useReadOnly } from "../read-only";

// Slice 7 Task 21 (Nic, 2026-12-02): the card "Documents on the case" in the case Context. The open of a case does not
// read the documents, so the card shows no read time and no count. Show reads the list of the documents with the viewer
// of its path (viewerOf, kind "case-documents"), 50 a page with More. Hide drops the rows. Nothing goes to browser
// storage. A card of another environment than the session's is not read (SourceViewer).

export const CASE_DOCUMENTS_TITLE = "Documents on the case";
export const CASE_DOCUMENTS_SUMMARY = "Show reads the list of the documents.";

// The source of the card. It is not a read: readAt is empty and the card does not show it. It holds the case id in its
// path only, and no document data.
export function caseDocumentsSource(caseId: number, environment: EnvironmentName): Source {
  return { id: "case-documents", name: CASE_DOCUMENTS_TITLE, environment, path: caseDocumentsPath(caseId), readAt: "", size: {} };
}

export function CaseDocumentsRow({ caseId, environment }: { caseId: number; environment: EnvironmentName }) {
  const { debug } = useDebug();
  const readOnly = useReadOnly();
  const source = caseDocumentsSource(caseId, environment);
  return (
    <li className="source-row source-row--scheme case-source" aria-label={CASE_DOCUMENTS_TITLE}>
      <div className="scheme-source__head case-source__head--fixed">
        <CaseSourceIcon name="documents" />
        <span className="scheme-source__summary">
          <span className="source-row__head">
            <span className="source-row__name">{CASE_DOCUMENTS_TITLE}</span>
            {readOnly && (
              <span className="source-row__read-only case-source__read-only">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  <path d="M8 11V8a4 4 0 018 0v3" />
                </svg>
                Read only
              </span>
            )}
          </span>
          <span className="source-row__meta">
            <EnvTag environment={environment} />
            <code className="scheme-source__id">{caseId}</code>
            {debug && <code className="source-row__path">{source.path}</code>}
          </span>
          <span className="scheme-source__counts">{CASE_DOCUMENTS_SUMMARY}</span>
        </span>
      </div>
      <SourceShow source={source} />
    </li>
  );
}
