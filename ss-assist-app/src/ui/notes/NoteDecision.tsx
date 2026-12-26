import { noteMoveText } from "../../domain/notes/items";
import type { NoteMoves } from "../../domain/notes/move";
import { MOVE_NOTES_TEXT } from "./move-notes";

// The decision of the person about notes that Assist cannot move with a system id (slice 13 Task 29). It shows above Confirm.
// Confirm stays off until the person ticks the box. The box writes nothing.

type NoteDecisionProps = { moves: NoteMoves; isDecided: boolean; locked: boolean; onDecide: (leave: boolean) => void };

export function NoteDecision({ moves: { problems, failed }, isDecided, locked, onDecide }: NoteDecisionProps) {
  return (
    <div role="group" aria-label={MOVE_NOTES_TEXT.decisionTitle} className="import-close" data-clarity-mask="true">
      <h3 className="export-card__label">{MOVE_NOTES_TEXT.decisionTitle}</h3>
      {failed !== undefined && (
        <>
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.notRead}</p>
          {failed !== "" && <p className="note-message">{failed}</p>}
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.askMaster}</p>
        </>
      )}
      {problems.length > 0 && (
        <>
          <p className="proposal-part__text">{MOVE_NOTES_TEXT.lead}</p>
          <ul>
            {problems.map((problem, index) => (
              <li key={index}>{noteMoveText(problem)}</li>
            ))}
          </ul>
        </>
      )}
      {problems.length > 0 && <p className="proposal-part__text">{MOVE_NOTES_TEXT.effect}</p>}
      {problems.length > 0 && <p className="proposal-part__text">{MOVE_NOTES_TEXT.other}</p>}
      <label className="find-filter__check">
        <input type="checkbox" checked={isDecided} disabled={locked} onChange={(event) => onDecide(event.target.checked)} /> {MOVE_NOTES_TEXT.leave}
      </label>
    </div>
  );
}
