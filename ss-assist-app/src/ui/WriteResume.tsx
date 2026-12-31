import { useId } from "react";
import { canLeaveNotes, continueKind } from "../domain/change/write-plan-store";
import { continueLines, recordLines, stepLine } from "../jobs/scheme/resume-lines";
import { liveNote } from "./parts/ConfirmBox";
import type { WritePlanEntry } from "../jobs/scheme/useWriteResume";
import { WRITE_RESUME_TEXT } from "../jobs/scheme/write-resume";

// The panel of a write that did not finish, slice 15 Task 12. It shows each step of the stored plan, with what Assist
// wrote to each record and what it did not write. The person can continue the write from the step that stopped, or
// dismiss it. Only these buttons start a continue or a dismiss. The plan holds ids and names only, so the panel shows no
// case or client data.

type Props = {
  entry: WritePlanEntry;
  messages?: ReadonlyMap<number, string>;
  continuing: boolean;
  // True when another run goes, or the session cannot write. The buttons are then off.
  off: boolean;
  onContinue: () => void;
  // The person gives up the move of the notes. Only this button does it.
  onLeaveNotes: () => void;
  onDismiss: () => void;
};

export function WriteResume({ entry, messages, continuing, off, onContinue, onLeaveNotes, onDismiss }: Props) {
  const { plan, notStored } = entry;
  const kind = continueKind(plan);
  const canContinue = kind === "continue" || kind === "check-save";
  const offersLeave = canLeaveNotes(plan);
  const changes = canContinue ? continueLines(plan) : [];
  // The live text, when the button can write. A screen reader reads it with the button.
  const note = canContinue && !off ? liveNote(plan.environment) : null;
  const noteId = useId();
  return (
    <section className="write-resume" aria-label={WRITE_RESUME_TEXT.heading} data-clarity-mask="true">
      <h3>{WRITE_RESUME_TEXT.heading}</h3>
      <p>{WRITE_RESUME_TEXT.lead}</p>
      {notStored && <p role="note">{WRITE_RESUME_TEXT.notStored}</p>}
      {kind === "before-save" && <p role="note">{plan.saveUnclear ? WRITE_RESUME_TEXT.saveUnclear : WRITE_RESUME_TEXT.beforeSave}</p>}
      {kind === "check-save" && <p role="note">{WRITE_RESUME_TEXT.saveCheck}</p>}
      <ol className="write-resume__steps">
        {plan.steps.map((step) => {
          const lines = recordLines(step);
          const message = messages?.get(step.n);
          return (
            <li key={step.n}>
              <span>{stepLine(step)}</span>
              {message !== undefined && <p className="write-resume__message">{message}</p>}
              {lines.length > 0 && (
                <ul>
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {changes.length > 0 && (
        <section aria-label={WRITE_RESUME_TEXT.changesHeading}>
          <h4>{WRITE_RESUME_TEXT.changesHeading}</h4>
          <ul>
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {continuing && <p role="status">{WRITE_RESUME_TEXT.continuing}</p>}
      {offersLeave && <p>{WRITE_RESUME_TEXT.leaveNotesNote}</p>}
      <p>{WRITE_RESUME_TEXT.dismissNote}</p>
      {note !== null && <p id={noteId}>{note}</p>}
      <div className="write-resume__actions">
        {canContinue && (
          <button type="button" className="small-button" aria-describedby={note !== null ? noteId : undefined} onClick={onContinue} disabled={off || continuing}>
            {WRITE_RESUME_TEXT.continue}
          </button>
        )}
        {offersLeave && (
          <button type="button" className="small-button" aria-describedby={note !== null ? noteId : undefined} onClick={onLeaveNotes} disabled={off || continuing}>
            {WRITE_RESUME_TEXT.leaveNotes}
          </button>
        )}
        <button type="button" className="small-button" onClick={onDismiss} disabled={off || continuing}>
          {WRITE_RESUME_TEXT.dismiss}
        </button>
      </div>
    </section>
  );
}
