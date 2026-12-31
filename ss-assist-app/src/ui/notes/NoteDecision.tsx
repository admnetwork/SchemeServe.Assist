import type { NoteConflict } from "../../domain/notes/conflicts";
import type { NoteMoves } from "../../domain/notes/move";
import { MOVE_NOTES_TEXT } from "../../jobs/notes/move-notes";
import { noteTime } from "./note-text";

// The decision of the person about notes that Assist cannot move with a system id (slice 13 Task 29). It shows above Confirm.
// Confirm stays off until the person ticks the box. The box writes nothing.

type NoteDecisionProps = { moves: NoteMoves; isDecided: boolean; locked: boolean; onDecide: (leave: boolean) => void };

// The page shows one proposal at a time, so it has one box.
const BOX_ID = "note-decision";

export function NoteDecision({ moves: { conflicts, failed }, isDecided, locked, onDecide }: NoteDecisionProps) {
  return (
    <div id={BOX_ID} role="group" tabIndex={-1} aria-label={MOVE_NOTES_TEXT.decisionTitle} className="import-close" data-clarity-mask="true">
      <h3 className="export-card__label">{MOVE_NOTES_TEXT.decisionTitle}</h3>
      {failed !== undefined && (
        <>
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.notRead}</p>
          {failed !== "" && <p className="note-message">{failed}</p>}
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.askMaster}</p>
        </>
      )}
      {conflicts.length > 0 && (
        <>
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.lead}</p>
          <ul className="note-conflicts">
            {conflicts.map((conflict, index) => (
              <Conflict key={index} conflict={conflict} />
            ))}
          </ul>
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.choice}</p>
        </>
      )}
      <label className="find-filter__check">
        <input type="checkbox" checked={isDecided} disabled={locked} onChange={(event) => onDecide(event.target.checked)} /> {MOVE_NOTES_TEXT.leave}
      </label>
    </div>
  );
}

const Conflict = ({ conflict: { notes } }: { conflict: NoteConflict }) => (
  <li>
    {notes.map(({ key, note, text }) => (
      <div key={key} className="note-conflicts__note">
        <p className="proposal-part__text">{text}</p>
        {note && (
          <>
            <blockquote className="note-text__body">{note.text}</blockquote>
            <p className="note-text__meta">
              {note.author}, {noteTime(note.savedAt)}
            </p>
          </>
        )}
      </div>
    ))}
  </li>
);

// The line near the top of the proposal, because the box can be below the part in view.
export function DecisionNeeded() {
  const go = () => {
    const box = document.getElementById(BOX_ID);
    // jsdom has no scrollIntoView.
    box?.scrollIntoView?.({ block: "center" });
    box?.focus({ preventScroll: true });
  };
  return (
    <p className="note-needed">
      <strong>{MOVE_NOTES_TEXT.needed}</strong>{" "}
      <button type="button" className="small-button" onClick={go}>
        {MOVE_NOTES_TEXT.goTo}
      </button>
    </p>
  );
}
