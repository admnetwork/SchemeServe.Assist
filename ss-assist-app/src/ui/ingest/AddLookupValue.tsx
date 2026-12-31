import { useEffect, useId, useRef, type ReactNode } from "react";
import { fileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { ConfirmBox } from "../parts/ConfirmBox";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { useUnloadAsk } from "../notes/useUnloadAsk";
import { LOOKUP_ROW_TEXT } from "../../jobs/submission/add-lookup-row";
import { useAddLookupValue, type LookupWrite } from "../../jobs/submission/useAddLookupValue";

// "Add a value to this list" on a decision whose options come from a data lookup (docs/specs/idea/add-lookup-row.md).
// Only a click on Confirm writes. The job is in src/jobs/submission/useAddLookupValue.ts.

type Props = { write: LookupWrite; lookupId: number; name: string; label: string; seed: string };
export function AddLookupValue({ write, lookupId, name, label, seed }: Props) {
  const job = useAddLookupValue(write, lookupId, name, seed);
  const { work, value, message, file, issue, added } = job;
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  const isSaving = work?.kind === "saving";
  useUnloadAsk(isSaving);
  const isOpen = work !== null;
  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  const typed = value.trim();
  return (
    <div className="add-lookup" data-clarity-mask="true">
      {/* The status element stays in the page, so a screen reader announces each result. */}
      <div role="status">
        {added.map((item) => (
          <p key={item} className="decision-row__note">
            {LOOKUP_ROW_TEXT.added(item)}
          </p>
        ))}
        {(work?.kind === "reading" || isSaving) && <p className="decision-row__note">{isSaving ? LOOKUP_ROW_TEXT.saving : LOOKUP_ROW_TEXT.reading}</p>}
        {message !== "" && <p className="decision-row__note">{message}</p>}
      </div>
      {work === null ? (
        <button
          ref={opener}
          type="button"
          className="small-button"
          onClick={job.open}
        >
          {LOOKUP_ROW_TEXT.open}
        </button>
      ) : (
        <>
          <input ref={input} className="decision-row__input" aria-label={LOOKUP_ROW_TEXT.value(label)} aria-describedby={noteId} value={value} readOnly={isSaving} onChange={(event) => job.setValue(event.target.value)} />
          <p id={noteId} className="decision-row__note">
            {LOOKUP_ROW_TEXT.shared}
          </p>
          {work.kind === "ready" && typed.includes("/") && <p className="decision-row__note">{LOOKUP_ROW_TEXT.slash}</p>}
          {work.kind === "ready" && (
            <ConfirmBox
              count={1}
              environment={write.environment}
              text={issue === undefined ? LOOKUP_ROW_TEXT.now(work.record.displayName, lookupId, work.record.rows.length, typed) : undefined}
              state={issue === undefined ? { kind: "enabled", onConfirm: job.confirm } : { kind: "blocked", reason: issue }}
            />
          )}
          <div className="export-row">
            {work.kind === "stopped" && (
              <button type="button" className="small-button" onClick={job.readAgain}>
                {LOOKUP_ROW_TEXT.again}
              </button>
            )}
            {file !== null && (
              <>
                <button type="button" className="small-button" onClick={() => void downloadFile(file.name, file.bytes, file.type)}>
                  {LOOKUP_ROW_TEXT.download}
                </button>
                <ViewButton label={FILE_VIEWER_TEXT.view} file={() => fileDocument({ name: file.name, type: file.type, content: file.bytes, place: "lookup-copy" })} />
              </>
            )}
            <button
              type="button"
              className="small-button"
              disabled={isSaving}
              onClick={() => {
                job.cancel();
                setTimeout(() => opener.current?.focus());
              }}
            >
              {LOOKUP_ROW_TEXT.cancel}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// The addValue of a decision row, or undefined when the question has no data lookup or the session cannot write.
export function addValueOf(write: LookupWrite | undefined, row: { name: string; formName: string | null }, seed = ""): ((label: string) => ReactNode) | undefined {
  const lookupId = write?.idOf(row.formName) ?? null;
  if (write === undefined || lookupId === null) return undefined;
  return (label) => <AddLookupValue write={write} lookupId={lookupId} name={row.name} label={label} seed={seed} />;
}
