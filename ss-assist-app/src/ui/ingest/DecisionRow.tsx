import { useId } from "react";
import type { ManualRow, RowPart } from "../../domain/ingest/manual-rows";
import { formatTime } from "../parts/SourceRow";
import { plainText } from "../plain-text";

// One decision row of the manual form, artboard S04 (D7) with the S05 states. A "Required" row is a required question
// with no answer. An "Invalid" row is a question that the check names. Each row has the question's own control: an
// option list, Yes or No, a date, a number, or text. Each answer goes to onAnswer by its answer name. An empty answer
// removes the person's answer. Core's message for the row shows as plain text only.
// Question text from the set can hold HTML. The row shows it as plain text only.

// The state of the options of one data lookup.
export type LookupState = { kind: "reading" } | { kind: "read"; options: string[] } | { kind: "failed"; text: string };

export type DecisionRowProps = {
  // The element id, so that the validation status can link to the row.
  id?: string;
  number: number;
  row: ManualRow;
  // The time of the check that gave the message, when that check is not for the current answers.
  messageAt?: string | null;
  // The current answer of each part, by answer name.
  values: Readonly<Record<string, string>>;
  // The options of the row's data lookup, for a FileLookup question.
  lookup?: LookupState;
  onAnswer: (name: string, value: string) => void;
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
} as const;

// The value that Core stores for a ticked CheckBox (set-behaviour.ts, defaultOf).
const TICKED = "checked";

// More options than this show as a drop-down, not as buttons.
const MAX_BUTTONS = 6;

export function readingLookupText(lookupId: number): string {
  return `Reading the options of data lookup ${lookupId}.`;
}

// The label of a row: its question text, else its form name, and its row.
function rowLabel(row: ManualRow): string {
  const text = plainText(row.text) || row.formName;
  return row.rowNumber === null ? text : `${text}, row ${row.rowNumber}`;
}

function OptionControl({ label, name, value, options, onAnswer }: { label: string; name: string; value: string; options: readonly string[]; onAnswer: (name: string, value: string) => void }) {
  if (options.length > MAX_BUTTONS) {
    return (
      <select className="decision-row__select" aria-label={label} value={value} onChange={(event) => onAnswer(name, event.target.value)}>
        <option value="">{DECISION_TEXT.choose}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div role="group" aria-label={label} className="decision-row__options">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={option === value ? "decision-option decision-option--chosen" : "decision-option"}
          aria-pressed={option === value}
          onClick={() => onAnswer(name, option)}
        >
          {option}
        </button>
      ))}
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
function PartControl({ part, label, value, lookup, onAnswer }: { part: RowPart; label: string; value: string; lookup?: LookupState; onAnswer: (name: string, value: string) => void }) {
  const { control } = part;
  if (control.kind === "tick") return <TickControl label={label} name={part.name} value={value} onAnswer={onAnswer} />;
  if (control.kind === "options") return <OptionControl label={label} name={part.name} value={value} options={control.options} onAnswer={onAnswer} />;
  if (control.kind === "lookup") {
    if (control.lookupId === null) {
      return (
        <>
          <p className="decision-row__note">{DECISION_TEXT.noLookupId}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} />
        </>
      );
    }
    if (lookup?.kind === "read") return <OptionControl label={label} name={part.name} value={value} options={lookup.options} onAnswer={onAnswer} />;
    if (lookup?.kind === "failed") {
      return (
        <>
          <p className="decision-row__note">{lookup.text}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} />
        </>
      );
    }
    return (
      <p className="decision-row__note" aria-live="polite">
        {readingLookupText(control.lookupId)}
      </p>
    );
  }
  const kind = control.kind === "text" ? (control.multiline ? "multiline" : "text") : control.kind;
  return <TextControl label={label} name={part.name} value={value} kind={kind} onAnswer={onAnswer} />;
}

export function DecisionRow({ id, number, row, messageAt = null, values, lookup, onAnswer }: DecisionRowProps) {
  const textId = useId();
  const messageId = useId();
  const label = rowLabel(row);
  const text = plainText(row.text) || row.formName;
  const { open } = row;
  const describedBy = row.message === null ? textId : `${textId} ${messageId}`;
  return (
    <div
      id={id}
      tabIndex={id === undefined ? undefined : -1}
      role="group"
      aria-label={`D${number} ${row.name}`}
      aria-describedby={describedBy}
      className={open ? "decision-row decision-row--open" : "decision-row"}
    >
      <div className="decision-row__head">
        <span className="decision-row__number mono">D{number}</span>
        <span className="decision-row__kind">{row.kind === "invalid" ? DECISION_TEXT.invalidKind : DECISION_TEXT.kind}</span>
        <span id={textId} className="decision-row__label">
          {text}
        </span>
        <code className="mono decision-row__form-name">{row.formName}</code>
        {row.rowNumber !== null && <span className="decision-row__row">row {row.rowNumber}</span>}
        <span className={open ? "decision-row__status" : "decision-row__status decision-row__status--done"}>
          {open ? DECISION_TEXT.needsYou : DECISION_TEXT.answered}
        </span>
      </div>
      {row.message !== null && (
        <p id={messageId} className="decision-row__message">
          <span className="decision-row__message-label">{DECISION_TEXT.messageLabel}</span> {row.message}
          {messageAt !== null && <span className="decision-row__message-label"> {`From the check at ${formatTime(messageAt)}.`}</span>}
        </p>
      )}
      {row.missing.length > 0 && <p className="decision-row__note">{DECISION_TEXT.answerHere}</p>}
      {row.inPlay === "possibly" && <p className="decision-row__note">{DECISION_TEXT.possibly}</p>}
      <div className="decision-row__controls">
        {row.parts.map((part) => {
          const control = (
            <PartControl
              key={part.name}
              part={part}
              label={part.label === null ? label : `${label}, ${part.label}`}
              value={values[part.name] ?? ""}
              lookup={lookup}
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
              <span className="decision-row__part-label" aria-hidden="true">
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
    </div>
  );
}
