import { useId, useState, type ReactNode } from "react";
import type { Source } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { Chevron, SchemeIcon } from "../icons";
import { setCounts } from "../../jobs/scheme/question-counts";
import { NotesScope, SchemeNotes } from "../notes/NoteMarks";
import { useReadOnly } from "../read-only";
import { SchemeConfigCards } from "./SchemeConfigCards";
import { formatTime, SourceRow } from "./SourceRow";

export type SchemeSource = {
  name: string;
  schemeId: number;
  // The parsed question set. Absent when the set does not parse.
  set?: QuestionSet;
  // The tree element. LoopWorkspace keeps it in a memo, so a keystroke does not render the tree again.
  tree?: ReactNode;
  // Opens the rules view of the scheme. Absent when the row has no Rules control.
  onRules?: () => void;
};

type SchemeSourceRowProps = SchemeSource & {
  // The reads that make this source: the scheme and the question set. The proposal keeps them as two sources.
  reads: readonly Source[];
  // Plain lines about the context, such as the lookup shortlist count of a scheme edit.
  notes?: readonly string[];
};

// The open scheme as one source row, as design A02 shows it. It starts open in place.
// The head shows the name, the environment, the id, the time read, and the counts.
// Debug adds each read with its API path, its read time, and its field names.
// Slice 7 Task 20: below the tree, a card for each kind of scheme configuration. Each card reads nothing before Show.
export function SchemeSourceRow({ name, schemeId, set, tree, reads, onRules, notes = [] }: SchemeSourceRowProps) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const { debug } = useDebug();
  const last = reads[reads.length - 1];
  const readOnly = useReadOnly();

  return (
    <li className="source-row source-row--scheme" aria-label={`Scheme ${name}`}>
      <button
        type="button"
        className="scheme-source__head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <Chevron open={open} size={14} />
        <SchemeIcon />
        <span className="scheme-source__summary">
          <span className="source-row__head">
            <span className="source-row__name">{name}</span>
            {readOnly && <span className="source-row__read-only">Read only</span>}
          </span>
          <span className="source-row__meta">
            {last && <EnvTag environment={last.environment} />}
            <code className="scheme-source__id">{schemeId}</code>
            {last && <time dateTime={last.readAt}>read {formatTime(last.readAt)}</time>}
          </span>
          {set && <span className="scheme-source__counts">{setCounts(set, debug)}</span>}
        </span>
      </button>
      {notes.map((text, index) => (
        <p key={index} className="scheme-source__note">
          {text}
        </p>
      ))}
      {onRules && (
        <div className="scheme-source__actions">
          <button type="button" className="small-button" onClick={onRules}>
            Rules
          </button>
        </div>
      )}
      <NotesScope schemeId={schemeId}>
        <SchemeNotes name={name} />
      </NotesScope>
      <div id={bodyId} className="scheme-source__body" hidden={!open}>
        {tree}
        {last && <SchemeConfigCards schemeId={schemeId} environment={last.environment} set={set} />}
        {debug && (
          <ul className="source-list scheme-source__reads" aria-label="Reads">
            {reads.map((source) => (
              <SourceRow key={source.id} source={source} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
