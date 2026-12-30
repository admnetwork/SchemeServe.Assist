import { useEffect, useId, useRef } from "react";

// The question before a control drops a specification build that has results (slice 11 Task 22). A build takes several
// minutes, and it is in memory only. The form is the form of "Close this import?" in ImportPanel.tsx. The workspace puts the
// focus back when the question goes.

export const LEAVE_TEXT = {
  ask: "Leave this build?",
  // True before an import, after a part of one, and for a build with a problem.
  lead: "This page holds the only whole copy of this build. If you leave, the plan and each built section go, and Assist cannot get them back. To keep the build, finish its import, or download its bundle. Assist gives the bundle only when no problem blocks the import.",
  confirm: "Yes, leave this build",
  cancel: "Cancel",
} as const;

export function LeaveBuild({ onLeave, onCancel }: { onLeave: () => void; onCancel: () => void }) {
  const leadId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <div role="group" aria-label={LEAVE_TEXT.ask} aria-describedby={leadId} className="import-close">
      <h2 className="export-card__label">{LEAVE_TEXT.ask}</h2>
      <p id={leadId} className="compare__note">
        {LEAVE_TEXT.lead}
      </p>
      <div className="export-row">
        <button type="button" className="small-button" onClick={onLeave}>
          {LEAVE_TEXT.confirm}
        </button>
        <button ref={cancel} type="button" className="small-button" onClick={onCancel}>
          {LEAVE_TEXT.cancel}
        </button>
      </div>
    </div>
  );
}
