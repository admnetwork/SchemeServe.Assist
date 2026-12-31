import type { EnvironmentName } from "../../domain/environments";
import { CASE_DOCUMENTS_TITLE, caseDocumentsSource } from "../../jobs/case/case-documents";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { SourceHead, useSourcePress } from "../parts/SourceRow";

// Slice 7 Task 21 (Nic, 2026-12-02): the card "Documents on the case" in the case Context. The open of a case does not
// read the documents, so the card shows no read time and no count. A press on the row reads the list of the documents with
// the viewer of its path (viewerOf, kind "case-documents"), 50 a page with More. A second press drops the rows. Nothing goes
// to browser storage. A card of another environment than the session's is not read (SourceViewer).

export const CASE_DOCUMENTS_SUMMARY = "Press the row to read the list of the documents.";

export function CaseDocumentsRow({ caseId, environment }: { caseId: number; environment: EnvironmentName }) {
  const { debug } = useDebug();
  const source = caseDocumentsSource(caseId, environment);
  const { press, viewer } = useSourcePress(source);
  return (
    <li className="source-row" aria-label={CASE_DOCUMENTS_TITLE}>
      <SourceHead source={source} press={press}>
        <div className="source-row__meta">
          <EnvTag environment={environment} />
          <code className="source-row__id">{caseId}</code>
          {debug && <code className="source-row__path">{source.path}</code>}
        </div>
        {press && <div className="source-row__meta source-row__count">{CASE_DOCUMENTS_SUMMARY}</div>}
      </SourceHead>
      {viewer}
    </li>
  );
}
