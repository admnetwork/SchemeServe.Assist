import type { ReactNode } from "react";
import type { MappingState } from "../../domain/bundle/mapping";
import { MAPPING_STATE_TEXT, type MappingNote } from "../../jobs/import/words";
import { CaseMarkIcon, Chevron, QuestionIcon, StageIcon, TickIcon, WarningIcon } from "../icons";

// The parts of one line of the mapping review and the rule match, artboards E10 and E11 (slice 19 Task 8).

// The icon has the meaning of the pill at the end of the line, so it is decorative.
export function StateMark({ state }: { state: MappingState }) {
  return (
    <span className={`map-row__mark map-row__mark--${state}`}>
      {state === "matched" ? <TickIcon /> : state === "choice" ? <QuestionIcon /> : state === "create" ? <PlusIcon /> : state === "unresolved" ? <StageIcon state="stopped" /> : <WarningIcon />}
    </span>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" className="icon">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function StatePill({ state }: { state: MappingState }) {
  return <span className={`mapping-pill mapping-pill--${state}`}>{MAPPING_STATE_TEXT[state]}</span>;
}

export function Arrow() {
  return (
    <span className="map-row__arrow">
      <CaseMarkIcon name="arrow" size={13} />
    </span>
  );
}

export function NewChip() {
  return <span className="map-row__new">new</span>;
}

export function NoteText({ note }: { note: MappingNote | undefined }) {
  return note ? <span className={`map-row__note map-row__note--${note.tone}`}>{note.text}</span> : null;
}

type SharedLineProps = {
  // The fixed name of the line, and the text that shows. A list of names can take the place of a count.
  name: string;
  label: string;
  title: string;
  state: MappingState;
  note: MappingNote | undefined;
  // How many of its items need the person now.
  openCount: number;
  isOpen: boolean;
  // True after the first time that the line opened. The items then stay on the page, so each one keeps its state.
  wasOpen: boolean;
  onToggle: () => void;
  // The key of the line, for a count that goes to it.
  mapKey: string;
  end?: ReactNode;
  children: () => ReactNode;
};

// Many items on one line. The line opens to its items.
export function SharedLine({ name, label, title, state, note, openCount, isOpen, wasOpen, onToggle, mapKey, end, children }: SharedLineProps) {
  return (
    <li className={openCount > 0 ? "map-row map-row--unresolved" : "map-row"} aria-label={name} data-map-key={mapKey} tabIndex={-1}>
      <div className="map-row__head">
        <StateMark state={state} />
        <span className="map-row__name">{title}</span>
        {(note || state === "create") && <Arrow />}
        {state === "create" && <NewChip />}
        <NoteText note={note} />
        {openCount > 0 && <span className="map-row__note map-row__note--danger">{`${openCount} open`}</span>}
        <span className="map-row__end">
          {end ?? <StatePill state={state} />}
          <button type="button" className="export-link" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} ${label}`} onClick={onToggle}>
            <Chevron open={isOpen} size={13} />
            {isOpen ? "Hide" : "Show"}
          </button>
        </span>
      </div>
      {wasOpen && (
        <div className="map-row__body" hidden={!isOpen}>
          {children()}
        </div>
      )}
    </li>
  );
}

