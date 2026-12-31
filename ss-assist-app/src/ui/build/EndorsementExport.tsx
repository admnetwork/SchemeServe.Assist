import { useId } from "react";
import { ENDORSEMENT_RESULT_TEXT, useEndorsementExport, type EndorsementExportOptions } from "../../jobs/export/useEndorsementExport";
import { ViewButton } from "../parts/FileViewer";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";

// The endorsement export of the open scheme (slice 11 Task 2). useEndorsementExport reads the scheme, writes the file, and holds
// the choice. This view shows them. It stands below ExportPanel, which says that an export only reads.

export const ENDORSEMENT_EXPORT_TEXT = {
  ...ENDORSEMENT_RESULT_TEXT,
  title: "Export endorsements to a Markdown file",
  // The first kinds of an export do not have Endorsements (useExportChoices.ts), so the text names the kind.
  lead: 'A bundle with the Endorsements kind already holds them. This is a separate Markdown file to read, edit, and load with "Load endorsements".',
  read: "Read endorsements",
  reading: "Assist is reading the endorsements and the insurers of the scheme.",
  insurer: "Insurer",
  all: "All insurers",
  insurerNote: 'One insurer gives the endorsements of that insurer and the endorsements for "Any insurer".',
  download: "Download endorsements",
  view: "View endorsements",
} as const;

export type EndorsementExportProps = EndorsementExportOptions & {
  // Told while a read runs, or while the person has a choice here.
  onUnsent?: ReportUnsent;
};

export function EndorsementExport({ onUnsent, ...options }: EndorsementExportProps) {
  const titleId = useId();
  const insurerId = useId();
  const { off = false } = options;
  const { state, choice, busy, file, unnamed, hasUnsent, isDownloaded, read, choose, give } = useEndorsementExport(options);
  useUnsent(hasUnsent, onUnsent, isDownloaded ? 0 : 1);

  return (
    <section className="proposal compare export-panel export-panel--second" aria-labelledby={titleId}>
      <header className="proposal__header">
        <h2 id={titleId} className="proposal__title">
          {ENDORSEMENT_EXPORT_TEXT.title}
        </h2>
      </header>
      <p className="compare__lead">{ENDORSEMENT_EXPORT_TEXT.lead}</p>
      <div className="export-row">
        <button type="button" className="primary-button" disabled={busy} aria-disabled={busy} onClick={read}>
          {ENDORSEMENT_EXPORT_TEXT.read}
        </button>
      </div>
      {state.status === "reading" && <WorkingLine text={ENDORSEMENT_EXPORT_TEXT.reading} />}
      {state.status === "failed" && (
        <p role="status" className="banner banner--stop">
          {state.reason}
        </p>
      )}
      {state.status === "ready" && (
        <>
          <p className="banner banner--all-done">{ENDORSEMENT_EXPORT_TEXT.readComplete(state.library.endorsements.length, state.library.insurers.length)}</p>
          <div className="export-card__field">
            <label htmlFor={insurerId} className="export-card__label">
              {ENDORSEMENT_EXPORT_TEXT.insurer}
            </label>
            <select
              id={insurerId}
              value={String(choice)}
              onChange={(event) => choose(event.target.value === "all" ? "all" : Number(event.target.value))}
            >
              <option value="all">{ENDORSEMENT_EXPORT_TEXT.all}</option>
              {state.library.insurers.map((insurer) => (
                <option key={insurer.insurerId} value={String(insurer.insurerId)}>
                  {insurer.name.trim() === "" ? `Insurer ${insurer.insurerId}` : insurer.name}
                </option>
              ))}
            </select>
            <p className="compare__note">{ENDORSEMENT_EXPORT_TEXT.insurerNote}</p>
          </div>
          {unnamed.length > 0 && (
            <p className="banner banner--unknown-outcome">{ENDORSEMENT_EXPORT_TEXT.unnamed(unnamed)}</p>
          )}
          <div className="export-row">
            <button type="button" className="small-button" disabled={off} aria-disabled={off} onClick={give}>
              {ENDORSEMENT_EXPORT_TEXT.download}
            </button>
            <ViewButton label={ENDORSEMENT_EXPORT_TEXT.view} file={() => file} disabled={off} />
          </div>
          {state.done !== undefined && <p role="status" className="banner banner--all-done">{state.done}</p>}
        </>
      )}
    </section>
  );
}
