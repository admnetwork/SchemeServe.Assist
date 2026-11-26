import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { FetchLike } from "../client/auth";
import { parseCaseId } from "../client/cases";
import { OPEN_CASE_TEXT } from "./case/useOpenCase";
import type { QuestionSetVersion } from "../client/schemes";
import type { Session } from "../client/session";
import { FindScheme, type SchemeChoice } from "./FindScheme";
import { SchemeChip } from "./SchemeChip";

export type SubjectBarProps = {
  session: Session;
  fetch: FetchLike;
  // The open scheme and its version, if any.
  subject?: SchemeChoice;
  // True when the last open of the subject failed.
  subjectFailed?: boolean;
  // The open case of the workspace, if any: the case id and the id of its latest case record.
  // The chip shows the ids only.
  openCase?: { caseId: number; caseRecordId: number };
  onOpen?: (choice: SchemeChoice) => void;
  // Opens a case by its case id. With it, the find panel has a "Case id" box. Until the find panel of slice 4 Task 4.
  onOpenCase?: (caseId: number) => void;
  onVersion?: (version: QuestionSetVersion) => void;
  // Opens the compare of two versions of the question set. Absent when no scheme is open.
  onCompare?: () => void;
  // True while a run is in progress, such as an open, a scheme edit, or a Confirm. Compare versions is then off.
  compareOff?: boolean;
  onSessionEnded?: () => void;
  // Give both to control the find panel from outside, such as from a starting point.
  // Without them, the bar keeps the open state itself.
  finding?: boolean;
  onFinding?: (open: boolean) => void;
};

export function SubjectBar(props: SubjectBarProps) {
  const { session, fetch, subject, subjectFailed, openCase, onOpen, onOpenCase, onVersion, onCompare, compareOff = false, onSessionEnded } =
    props;
  const [ownFinding, setOwnFinding] = useState(false);
  const controlled = props.finding !== undefined && props.onFinding !== undefined;
  const finding = controlled ? props.finding === true : ownFinding;
  const setFinding = (open: boolean) => (controlled ? props.onFinding?.(open) : setOwnFinding(open));
  const button = useRef<HTMLButtonElement>(null);

  // The focus goes back to "Open or find", so a keyboard user does not lose the place.
  function close() {
    setFinding(false);
    button.current?.focus();
  }

  return (
    <>
      <div className="subject-bar">
        <span className="subject-bar__label">Subject</span>
        {subject ? (
          <SchemeChip subject={subject} failed={subjectFailed} onVersion={(version) => onVersion?.(version)} />
        ) : (
          <span className="subject-bar__empty">No subject yet</span>
        )}
        {subject && onCompare && (
          <button type="button" className="small-button" disabled={compareOff} aria-disabled={compareOff} onClick={onCompare}>
            Compare versions
          </button>
        )}
        {openCase !== undefined && (
          <div role="group" aria-label="Open case" className="subject-chip">
            <span className="subject-chip__kind">Case</span>
            <span className="mono subject-chip__id">{openCase.caseId}</span>
            <span className="mono subject-chip__id">record {openCase.caseRecordId}</span>
          </div>
        )}
        <button
          ref={button}
          type="button"
          className="small-button"
          aria-expanded={finding}
          aria-controls={finding ? "find-scheme" : undefined}
          onClick={() => setFinding(!finding)}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          Open or find
        </button>
      </div>
      {finding && (
        <div className="find-scheme-layer" id="find-scheme">
          <FindScheme
            session={session}
            fetch={fetch}
            onClose={close}
            onSessionEnded={onSessionEnded}
            onOpen={(choice) => {
              close();
              onOpen?.(choice);
            }}
          />
          {onOpenCase && (
            <OpenCaseById
              onClose={close}
              onOpen={(caseId) => {
                close();
                onOpenCase(caseId);
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

const CASE_TEXT = {
  title: "Open a case",
  field: "Case id",
  hint: "The case id that the SchemeServe case screen shows.",
  invalid: OPEN_CASE_TEXT.invalidId,
} as const;

// The "Case id" box of the find panel. An id that is not a whole number sends no call, and the panel stays open.
function OpenCaseById({ onOpen, onClose }: { onOpen: (caseId: number) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const caseId = parseCaseId(text);
    if (caseId === null) {
      setInvalid(true);
      return;
    }
    onOpen(caseId);
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onClose();
  }

  return (
    <section className="card find-scheme" aria-labelledby="find-case-title" onKeyDown={closeOnEscape}>
      <h2 className="find-scheme__title" id="find-case-title">
        {CASE_TEXT.title}
      </h2>
      <form className="find-scheme__form" onSubmit={submit}>
        <div className="field find-scheme__field">
          <label className="field__label" htmlFor="find-case-id">
            {CASE_TEXT.field}
          </label>
          <input
            id="find-case-id"
            className="input mono"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby="find-case-hint"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setInvalid(false);
            }}
          />
          <span className="field__hint" id="find-case-hint">
            {CASE_TEXT.hint}
          </span>
        </div>
        <button type="submit" className="primary-button">
          Open case
        </button>
      </form>
      {invalid && (
        <p className="error" role="alert">
          {CASE_TEXT.invalid}
        </p>
      )}
    </section>
  );
}
