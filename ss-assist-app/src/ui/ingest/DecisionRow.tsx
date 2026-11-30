import { useId, type KeyboardEvent } from "react";
import type { ManualRow, RowPart } from "../../domain/ingest/manual-rows";
import type { ClefView, DecisionKind, DerivedView } from "../../domain/ingest/resolve";
import { formatTime } from "../parts/SourceRow";
import { plainText } from "../plain-text";
import type { VisionMark } from "../../domain/ingest/page-vision";
import { QuotePlaces } from "./QuotePlaces";
import { VisionMarks } from "./VisionMarks";
import { WorkingLine } from "../parts/WorkingLine";

// One decision row, artboard S04, for the manual form and for the facts review. Both give a DecisionView, so the two
// use one row and one set of part controls. In the manual form (S04 D7, with the S05 states): A "Required" row is a required question
// with no answer. An "Invalid" row is a question that the check names. Each row has the question's own control: an
// option list, Yes or No, a date, a number, or text. Each answer goes to onAnswer by its answer name. An empty answer
// removes the person's answer. Core's message for the row shows as plain text only.
// Question text from the set can hold HTML. The row shows it as plain text only.

// The state of the options of one data lookup.
export type LookupState = { kind: "reading" } | { kind: "read"; options: string[] } | { kind: "failed"; text: string };

// The status of a row: open and waiting for the person, Clef's option preselected and not accepted, the value that code
// derived preselected and not accepted (T9f), closed by the person, Clef's or the derived option accepted, or the
// person's option in place of Clef's or the derived one.
export type DecisionStatus = "needs-you" | "clef-chose" | "derived-chose" | "answered" | "accepted" | "changed";

// One quote of the submission that the row settles. text is the span that code found in the submission. vision is
// present only when the quote is on a page that the vision model read (Task 18c).
export type RowQuote = { factId: string; text: string; locator: string | null; vision?: VisionMark; places?: number };

// The one model of a decision row.
export type DecisionView = {
  // The answer name. The row's accessible name is "D<n> <name>".
  name: string;
  kind: DecisionKind;
  text: string | null;
  formName: string | null;
  rowNumber: number | null;
  parts: RowPart[];
  // A DropDown or Radio with no options: no value can fit it, so the row offers no control.
  noOptions: boolean;
  // Core's message from the check, or null. Plain text only.
  message: string | null;
  // Fixed notes of the row, made by code.
  notes: string[];
  status: DecisionStatus;
  open: boolean;
  quotes: RowQuote[];
  clef: ClefView | null;
  // The value that code derived from a date of the submission, or null (T9f).
  derived?: DerivedView | null;
  // The label of each option whose label differs from its value.
  labels?: ReadonlyMap<string, string>;
  // The options of a conflict: the values of the facts. They replace the control of the question.
  choices?: string[];
};

export type DecisionRowProps = {
  // The element id, so that the validation status can link to the row.
  id?: string;
  number: number;
  // A manual row, or a view. A manual row becomes a view with manualRowView.
  row?: ManualRow;
  view?: DecisionView;
  // The time of the check that gave the message, when that check is not for the current answers.
  messageAt?: string | null;
  // The current answer of each part, by answer name.
  values: Readonly<Record<string, string>>;
  // The options of the row's data lookup, for a FileLookup question.
  lookup?: LookupState;
  onAnswer: (name: string, value: string) => void;
  // The facts review: focus or a click selects the row, and a key press moves or accepts.
  onSelect?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  selected?: boolean;
  // The facts review: accept Clef's preselected option, as Enter on the row does. A drop-down needs it.
  onAcceptClef?: () => void;
};

export const DECISION_TEXT = {
  kind: "Required",
  invalidKind: "Invalid",
  messageLabel: "Message from the platform",
  needsYou: "Needs you",
  answered: "Answered by you",
  answerHere: "The scheme requires an answer to this question. Answer here.",
  possibly: "Possibly in play. Assist cannot work out a trigger of this question. The check decides.",
  noLookupId: "The question names no data lookup that Assist can read. Type the answer.",
  choose: "Choose an option",
  requiredPart: "Required part",
  optionalPart: "Optional",
  tick: "Tick for yes",
  misfit: "Misfit",
  gate: "Gate",
  conflict: "Conflict",
  clefChose: "Clef chose. Not accepted yet.",
  derive: "Derived",
  derivedChose: "Worked out by code. Not accepted yet.",
  derivedMark: "Derived",
  derivedHad: (value: string) => `Code had worked out ${value}.`,
  acceptDerived: (value: string) => `Accept the value that code worked out, ${value}`,
  accepted: "Accepted",
  changed: "Changed by you",
  clef: "Clef",
  noFact: "No fact in the submission for this question.",
  underThreshold: (percent: number) => `Clef's score is under the ${percent}% threshold, so nothing is selected.`,
  clefHad: (option: string) => `Clef had chosen ${option}.`,
  accept: "Accept",
  acceptClef: (option: string) => `Accept Clef's choice ${option}`,
  // A long list gets no Clef call (Nic, 2026-11-27). MAX_LISTED_OPTIONS in long-lists.ts holds the 255.
  longList: "The list has more than 255 options, so Clef gives no proposal. Choose the option.",
} as const;

export const KIND_LABEL: Record<DecisionKind, string> = {
  required: DECISION_TEXT.kind,
  invalid: DECISION_TEXT.invalidKind,
  misfit: DECISION_TEXT.misfit,
  gate: DECISION_TEXT.gate,
  conflict: DECISION_TEXT.conflict,
  derive: DECISION_TEXT.derive,
};

export const STATUS_TEXT: Record<DecisionStatus, string> = {
  "needs-you": DECISION_TEXT.needsYou,
  "clef-chose": DECISION_TEXT.clefChose,
  "derived-chose": DECISION_TEXT.derivedChose,
  answered: DECISION_TEXT.answered,
  accepted: DECISION_TEXT.accepted,
  changed: DECISION_TEXT.changed,
};

// The view of a manual row.
export function manualRowView(row: ManualRow): DecisionView {
  const notes: string[] = [];
  if (row.missing.length > 0) notes.push(DECISION_TEXT.answerHere);
  if (row.inPlay === "possibly") notes.push(DECISION_TEXT.possibly);
  return {
    name: row.name,
    kind: row.kind,
    text: row.text,
    formName: row.formName,
    rowNumber: row.rowNumber,
    parts: row.parts,
    noOptions: false,
    message: row.message,
    notes,
    status: row.open ? "needs-you" : "answered",
    open: row.open,
    quotes: [],
    clef: null,
    derived: null,
  };
}

// "Clef 91%".
export function clefMark(score: number): string {
  return `${DECISION_TEXT.clef} ${Math.round(score * 100)}%`;
}

// The option that a row proposes: the value that code derived, else Clef's option (T9f). mark is the text beside it,
// and accept is the accessible name of its Accept button.
type Proposal = { option: string; preselected: boolean; mark: string; accept: (shown: string) => string };

function proposalOf(row: { clef: ClefView | null; derived?: DerivedView | null }): Proposal | null {
  if (row.derived) return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.derivedMark, accept: DECISION_TEXT.acceptDerived };
  if (row.clef !== null) return { option: row.clef.option, preselected: row.clef.preselected, mark: clefMark(row.clef.score), accept: DECISION_TEXT.acceptClef };
  return null;
}

// The value that Core stores for a ticked CheckBox (set-behaviour.ts, defaultOf).
const TICKED = "checked";

// More options than this show as a drop-down, not as buttons.
const MAX_BUTTONS = 6;

export function readingLookupText(lookupId: number): string {
  return `Reading the options of data lookup ${lookupId}.`;
}

// The label of a row: its question text, else its form name, and its row.
function rowLabel(row: DecisionView): string {
  const text = plainText(row.text) || row.formName || row.name;
  return row.rowNumber === null ? text : `${text}, row ${row.rowNumber}`;
}

type OptionProps = {
  label: string;
  name: string;
  value: string;
  options: readonly string[];
  onAnswer: (name: string, value: string) => void;
  clef?: Proposal | null;
  labels?: ReadonlyMap<string, string>;
  onAcceptClef?: () => void;
};

// An option list. The person's choice has a solid outline and a tick. A preselected proposal, Clef's option above the
// threshold or the value that code derived (T9f), has a dashed outline while the person has not answered. The proposal
// shows its mark beside it: the word Clef and its score, or the word Derived. clef holds the proposal of either kind.
function OptionControl({ label, name, value, options, onAnswer, clef = null, labels, onAcceptClef }: OptionProps) {
  const shown = (option: string) => labels?.get(option) ?? option;
  if (options.length > MAX_BUTTONS) {
    // Clef's option above the threshold is the shown value of the drop-down while the person has not answered, with a
    // dashed outline, as the dashed button of a short list. To show it is not to accept it: the answer stays empty.
    // A drop-down gives no change event when the person picks the value that it already shows. So an Accept button
    // beside it accepts Clef's option, as Enter on the row does. A pick of any other option is the person's answer.
    const dashed = clef !== null && clef.preselected && value === "" && options.includes(clef.option);
    return (
      <span className="decision-option__item">
        <select
          className={dashed ? "decision-row__select decision-row__select--clef" : "decision-row__select"}
          aria-label={label}
          value={dashed ? clef.option : value}
          onChange={(event) => onAnswer(name, event.target.value)}
        >
          <option value="">{DECISION_TEXT.choose}</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {clef !== null && option === clef.option ? `${shown(option)}, ${clef.mark}` : shown(option)}
            </option>
          ))}
        </select>
        {clef !== null && !dashed && <span>{shown(clef.option)}</span>}
        {/* The shown option of a dashed drop-down carries the mark. S04 shows the mark once. */}
        {clef !== null && !dashed && <span className="clef-mark">{clef.mark}</span>}
        {dashed && onAcceptClef !== undefined && (
          <button type="button" className="small-button" aria-label={clef.accept(shown(clef.option))} onClick={onAcceptClef}>
            {DECISION_TEXT.accept}
          </button>
        )}
      </span>
    );
  }
  return (
    <div role="group" aria-label={label} className="decision-row__options">
      {options.map((option) => {
        const isClef = clef !== null && option === clef.option;
        let className = "decision-option";
        if (option === value) className += " decision-option--chosen";
        else if (isClef && clef.preselected && value === "") className += " decision-option--clef";
        return (
          <span key={option} className="decision-option__item">
            <button type="button" className={className} aria-pressed={option === value} onClick={() => onAnswer(name, option)}>
              {shown(option)}
            </button>
            {isClef && <span className="clef-mark">{clef.mark}</span>}
          </span>
        );
      })}
    </div>
  );
}

function TextControl({ label, name, value, kind, onAnswer }: { label: string; name: string; value: string; kind: "date" | "number" | "text" | "multiline"; onAnswer: (name: string, value: string) => void }) {
  if (kind === "multiline") {
    return <textarea className="decision-row__input" aria-label={label} rows={3} value={value} onChange={(event) => onAnswer(name, event.target.value)} />;
  }
  return (
    <input
      className="decision-row__input"
      aria-label={label}
      type={kind === "date" ? "date" : "text"}
      inputMode={kind === "number" ? "decimal" : undefined}
      value={value}
      onChange={(event) => onAnswer(name, event.target.value)}
    />
  );
}

// A CheckBox: ticked sends "checked", as Core stores a ticked box. Not ticked sends an empty answer.
function TickControl({ label, name, value, onAnswer }: { label: string; name: string; value: string; onAnswer: (name: string, value: string) => void }) {
  return (
    <label className="decision-row__tick">
      {/* The title shows the question text. The box has it as its accessible name only. */}
      <input type="checkbox" aria-label={label} checked={value === TICKED} onChange={(event) => onAnswer(name, event.target.checked ? TICKED : "")} />
      <span aria-hidden="true">{DECISION_TEXT.tick}</span>
    </label>
  );
}

// The control of one part. Each part has its own control: a name composite has options for its title only.
type PartProps = {
  part: RowPart;
  label: string;
  value: string;
  lookup?: LookupState;
  onAnswer: (name: string, value: string) => void;
  clef?: Proposal | null;
  labels?: ReadonlyMap<string, string>;
  choices?: string[];
  onAcceptClef?: () => void;
};

function PartControl({ part, label, value, lookup, onAnswer, clef, labels, choices, onAcceptClef }: PartProps) {
  const { control } = part;
  if (choices !== undefined) return <OptionControl label={label} name={part.name} value={value} options={choices} onAnswer={onAnswer} />;
  if (control.kind === "tick") return <TickControl label={label} name={part.name} value={value} onAnswer={onAnswer} />;
  if (control.kind === "options") {
    return <OptionControl label={label} name={part.name} value={value} options={control.options} onAnswer={onAnswer} clef={clef} labels={labels} onAcceptClef={onAcceptClef} />;
  }
  if (control.kind === "lookup") {
    if (control.lookupId === null) {
      return (
        <>
          <p className="decision-row__note">{DECISION_TEXT.noLookupId}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} />
        </>
      );
    }
    if (lookup?.kind === "read") return <OptionControl label={label} name={part.name} value={value} options={lookup.options} onAnswer={onAnswer} clef={clef} onAcceptClef={onAcceptClef} />;
    if (lookup?.kind === "failed") {
      return (
        <>
          <p className="decision-row__note">{lookup.text}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} />
        </>
      );
    }
    return (
      <WorkingLine text={readingLookupText(control.lookupId)} size="small" />
    );
  }
  const kind = control.kind === "text" ? (control.multiline ? "multiline" : "text") : control.kind;
  return <TextControl label={label} name={part.name} value={value} kind={kind} onAnswer={onAnswer} />;
}

export function DecisionRow({ id, number, row: manual, view, messageAt = null, values, lookup, onAnswer, onSelect, onKeyDown, selected = false, onAcceptClef }: DecisionRowProps) {
  const textId = useId();
  const messageId = useId();
  const row = view ?? (manual ? manualRowView(manual) : null);
  if (row === null) return null;
  const label = rowLabel(row);
  const text = plainText(row.text) || row.formName || row.name;
  const { open } = row;
  const describedBy = row.message === null ? textId : `${textId} ${messageId}`;
  const review = view !== undefined;
  let className = open ? "decision-row decision-row--open" : "decision-row";
  if (selected) className += " decision-row--selected";
  const onePart = row.parts.length === 1;
  const chosen = row.parts.length === 1 ? (values[row.parts[0].name] ?? "") : "";
  return (
    <div
      id={id}
      tabIndex={review ? 0 : id === undefined ? undefined : -1}
      role="group"
      aria-label={`D${number} ${row.name}`}
      aria-describedby={describedBy}
      className={className}
      onFocus={onSelect && ((event) => event.target === event.currentTarget && onSelect())}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <div className="decision-row__head">
        <span className="decision-row__number mono">D{number}</span>
        <span className="decision-row__kind">{KIND_LABEL[row.kind]}</span>
        <span id={textId} className="decision-row__label">
          {text}
        </span>
        {row.formName !== null && <code className="mono decision-row__form-name">{row.formName}</code>}
        {row.rowNumber !== null && <span className="decision-row__row">row {row.rowNumber}</span>}
        <span className={open ? "decision-row__status" : "decision-row__status decision-row__status--done"}>{STATUS_TEXT[row.status]}</span>
      </div>
      {row.quotes.map((quote) => (
        <p key={quote.factId} className="decision-row__quote">
          {/* The quote is the text that code found in the submission. Plain text only. */}
          <q>{quote.text}</q>
          {quote.locator !== null && <span className="decision-row__locator">{quote.locator}</span>}
          <QuotePlaces places={quote.places} />
          <VisionMarks mark={quote.vision} />
        </p>
      ))}
      {row.message !== null && (
        <p id={messageId} className="decision-row__message">
          <span className="decision-row__message-label">{DECISION_TEXT.messageLabel}</span> {row.message}
          {messageAt !== null && <span className="decision-row__message-label"> {`From the check at ${formatTime(messageAt)}.`}</span>}
        </p>
      )}
      {row.notes.map((note) => (
        <p key={note} className="decision-row__note">
          {note}
        </p>
      ))}
      {!row.noOptions && (
        <div className="decision-row__controls">
          {row.parts.map((part) => {
            const control = (
              <PartControl
                key={part.name}
                part={part}
                label={part.label === null ? label : `${label}, ${part.label}`}
                value={values[part.name] ?? ""}
                lookup={lookup}
                clef={onePart ? proposalOf(row) : null}
                labels={row.labels}
                choices={onePart ? row.choices : undefined}
                onAcceptClef={onePart ? onAcceptClef : undefined}
                onAnswer={(name, value) => {
                  onAnswer(name, value);
                  for (const copy of part.copies ?? []) onAnswer(copy, value);
                }}
              />
            );
            if (part.label === null) return control;
            // A composite part shows its label, not only an aria label.
            return (
              <div key={part.name} className="decision-row__part">
                <span className="decision-row__part-label">
                  <span>{part.label}</span>{" "}
                  <span className={part.required ? "decision-row__part-mark decision-row__part-mark--required" : "decision-row__part-mark"}>
                    {part.required ? DECISION_TEXT.requiredPart : DECISION_TEXT.optionalPart}
                  </span>
                </span>
                {control}
              </div>
            );
          })}
        </div>
      )}
      {row.status === "changed" && row.derived && row.derived.value !== chosen && (
        <p className="decision-row__note">{DECISION_TEXT.derivedHad(row.labels?.get(row.derived.value) ?? row.derived.value)}</p>
      )}
      {row.status === "changed" && !row.derived && row.clef !== null && row.clef.option !== chosen && (
        <p className="decision-row__note">
          <span>{DECISION_TEXT.clefHad(row.labels?.get(row.clef.option) ?? row.clef.option)}</span> <span className="clef-mark">{clefMark(row.clef.score)}</span>
        </p>
      )}
    </div>
  );
}
