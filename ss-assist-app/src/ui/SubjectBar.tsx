import { useRef, useState } from "react";
import type { FetchLike } from "../client/auth";
import type { QuestionSetVersion } from "../client/schemes";
import type { Session } from "../client/session";
import { FindScheme, type SchemeChoice } from "./FindScheme";
import { JobIcon } from "./icons";
import { SchemeChip } from "./SchemeChip";

// The reason that Start is off.
export const START_BUSY = "Assist is busy. Start is off until the run ends.";
const USAGE_BUSY = "Assist is busy. Usage is off until the run ends.";
const PERSONAL_BUSY = "Assist is busy. Sanitise data is off until the run ends.";
const FIND_BUSY = "Assist is busy. Open or find is off until the run ends.";

export type SubjectBarProps = {
  // The kind of the open view. The bar marks its button.
  current?: string;
  session: Session;
  fetch: FetchLike;
  // The open scheme and its version, if any.
  subject?: SchemeChoice;
  // True when the last open of the subject failed.
  subjectFailed?: boolean;
  // The open case of the workspace, if any: the case id and the id of its latest case record.
  // The chip shows the ids only.
  openCase?: { caseId: number; caseRecordId: number };
  // Shows the case view of the open case again, for example after the find panel took the proposal column.
  onShowCase?: () => void;
  // True while a loop or a Confirm runs. A click on the case chip then does nothing.
  showCaseOff?: boolean;
  onOpen?: (choice: SchemeChoice) => void;
  onVersion?: (version: QuestionSetVersion) => void;
  // The reason that a change of version is off, or undefined.
  versionsOff?: string;
  // Opens the compare of two versions of the question set. Absent when no scheme is open.
  onCompare?: () => void;
  // True while a run is in progress, such as an open, a scheme edit, or a Confirm. Compare versions is then off.
  compareOff?: boolean;
  // Opens the submission drop of the open scheme. Absent when no scheme is open. compareOff turns it off too.
  onSubmission?: () => void;
  // Opens the export panel of the open scheme. Absent when no scheme is open. compareOff turns it off too.
  onExport?: () => void;
  // Opens the generator of answer sets of the open scheme (slice 13 Task 37). compareOff turns it off too.
  onSynthetic?: () => void;
  // Opens the product specification of the open scheme. compareOff turns it off too.
  onSpecification?: () => void;
  onTables?: () => void;
  // Opens the endorsement load of the open scheme (slice 11 Task 3). Give it only in a session that can write.
  onLoadEndorsements?: () => void;
  // True while another run is in progress. Load endorsements is then off.
  loadEndorsementsOff?: boolean;
  // Opens the import panel. Give it only while no scheme is open, in a session that can write (slice 7 Task 6, artboard E07).
  onImport?: () => void;
  // True while a run is in progress. Import a bundle is then off.
  importOff?: boolean;
  // Clears the subject, the open case, and the proposal column, so the start cards show again (slice 7 Task 16).
  // Give it only while a subject, an open case, or a proposal column is open.
  onStart?: () => void;
  // True while a loop, a scheme edit, a Confirm, an import run, a request in words, a submission run, or an export
  // read is in progress. Start is then off, and its title gives the reason.
  startOff?: boolean;
  // True while a specification build makes its calls, and while its import runs. Open or find is then off, because it
  // closes the build. A check of answer sets turns it off too, because another scheme drops the sets.
  findOff?: boolean;
  // Opens the usage page (slice 14 Task 16). Give it only for an AdmSuperUser.
  onUsage?: () => void;
  // Opens the panel that finds the personal data of a document (slice 13 Task 42).
  onPersonal?: () => void;
  // True while a run is in progress. Sanitise data is then off.
  personalOff?: boolean;
  // True while a run is in progress. Usage is then off, and its title gives the reason.
  usageOff?: boolean;
  onSessionEnded?: () => void;
  // Give both to control the find panel from outside, such as from a starting point.
  // Without them, the bar keeps the open state itself.
  finding?: boolean;
  onFinding?: (open: boolean) => void;
};

export function SubjectBar(props: SubjectBarProps) {
  const { session, fetch, current, subject, subjectFailed, openCase, onShowCase, showCaseOff = false, onOpen, onVersion, versionsOff, onCompare, compareOff = false, onSubmission, onExport, onSynthetic, onSpecification, onTables, onLoadEndorsements, loadEndorsementsOff = false, onImport, importOff = false, onStart, startOff = false, findOff = false, onUsage, usageOff = false, onPersonal, personalOff = false, onSessionEnded } =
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
        {onStart && (
          <button
            type="button"
            className="small-button"
            disabled={startOff}
            aria-disabled={startOff}
            title={startOff ? START_BUSY : undefined}
            onClick={onStart}
          >
            <JobIcon name="start" />
            Start
          </button>
        )}
        {subject ? (
          <SchemeChip subject={subject} failed={subjectFailed} versionsOff={versionsOff} onVersion={(version) => onVersion?.(version)} />
        ) : (
          <span className="subject-bar__empty">No subject yet</span>
        )}
        {subject && onCompare && (
          <button type="button" className="small-button" aria-current={current === "compare" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onCompare}>
            <JobIcon name="compare" />
            Compare versions
          </button>
        )}
        {subject && onSubmission && (
          <button type="button" className="small-button" aria-current={current === "ingest" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onSubmission}>
            <JobIcon name="page" />
            Add a submission
          </button>
        )}
        {subject && onExport && (
          <button type="button" className="small-button" aria-current={current === "export" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onExport}>
            <JobIcon name="up" />
            Export
          </button>
        )}
        {subject && onSynthetic && (
          <button type="button" className="small-button" aria-current={current === "synthetic" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onSynthetic}>
            <JobIcon name="answers" />
            Make answer sets
          </button>
        )}
        {subject && onSpecification && (
          <button type="button" className="small-button" aria-current={current === "specification" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onSpecification}>
            <JobIcon name="words" />
            Product specification
          </button>
        )}
        {subject && onTables && (
          <button type="button" className="small-button" aria-current={current === "tables" ? "true" : undefined} disabled={compareOff} aria-disabled={compareOff} onClick={onTables}>
            <JobIcon name="table" />
            Export tables
          </button>
        )}
        {subject && onLoadEndorsements && (
          <button type="button" className="small-button" aria-current={current === "endorsement-load" ? "true" : undefined} disabled={loadEndorsementsOff} aria-disabled={loadEndorsementsOff} onClick={onLoadEndorsements}>
            <JobIcon name="shield" />
            Load endorsements
          </button>
        )}
        {!subject && onImport && (
          <button type="button" className="small-button" aria-current={current === "import" ? "true" : undefined} disabled={importOff} aria-disabled={importOff} onClick={onImport}>
            <JobIcon name="down" />
            Import a bundle
          </button>
        )}
        {openCase !== undefined && (
          <div role="group" aria-label="Open case" className="subject-chip" data-clarity-mask="true">
            <button
              type="button"
              className="subject-chip__show"
              aria-label={`Show case ${openCase.caseId}, record ${openCase.caseRecordId}`}
              aria-disabled={showCaseOff || !onShowCase ? true : undefined}
              onClick={() => {
                if (!showCaseOff) onShowCase?.();
              }}
            >
              <span className="subject-chip__kind">Case</span>
              <span className="mono subject-chip__id">{openCase.caseId}</span>
              <span className="mono subject-chip__id">record {openCase.caseRecordId}</span>
            </button>
          </div>
        )}
        <button
          ref={button}
          type="button"
          className="small-button"
          disabled={findOff}
          title={findOff ? FIND_BUSY : undefined}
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
        {onPersonal && (
          <button type="button" className="small-button" aria-current={current === "personal" ? "true" : undefined} disabled={personalOff} aria-disabled={personalOff} title={personalOff ? PERSONAL_BUSY : undefined} onClick={onPersonal}>
            <JobIcon name="person" />
            Sanitise data
          </button>
        )}
        {onUsage && (
          <button type="button" className="small-button" aria-current={current === "usage" ? "true" : undefined} disabled={usageOff} aria-disabled={usageOff} title={usageOff ? USAGE_BUSY : undefined} onClick={onUsage}>
            <JobIcon name="chart" />
            Usage
          </button>
        )}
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
        </div>
      )}
    </>
  );
}
