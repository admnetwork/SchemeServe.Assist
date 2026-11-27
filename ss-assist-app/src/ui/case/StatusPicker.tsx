import { useId } from "react";
import { statusPickerLabel, type TargetStatus } from "../../domain/case/statuses";

// The status picker of the open case, artboard C03. It offers the 10 statuses that POST /quote/{id}:setstatus accepts,
// in the order of C03. Error and Imminent can be read but never set, so they are not offered. A pick only builds a
// proposal. Nothing is written until the person presses Confirm in it.

export const PICKER_ORDER: readonly TargetStatus[] = [
  "Quotation",
  "User Saved",
  "Pending",
  "More Info",
  "On Cover",
  "Draft",
  "Declined",
  "NTU",
  "Lapsed",
  "Cancelled",
];

export const PICKER_TEXT = {
  title: "Set the status of the latest record",
  now: "now",
  current: "current",
  notKnown: "not known",
  hint: "Picking a status builds a proposal with one step. Nothing is written until you press Confirm in it.",
  busy: "Assist is applying a change. Wait for it to finish.",
} as const;

type StatusPickerProps = {
  // The status of the latest record, from the record. Null when the record holds no status text.
  current: string | null;
  onPick: (target: TargetStatus) => void;
  // A reason that turns the picker off for now, such as a Confirm run.
  offReason?: string;
};

export function StatusPicker({ current, onPick, offReason }: StatusPickerProps) {
  const reasonId = useId();
  return (
    <div role="group" aria-label={PICKER_TEXT.title} className="status-picker">
      <div className="status-picker__head">
        <span className="status-picker__title">{PICKER_TEXT.title}</span>
        <span className="status-picker__label">{PICKER_TEXT.now}</span>
        <span className="find-case__tag">{current ?? PICKER_TEXT.notKnown}</span>
      </div>
      <div className="status-picker__options">
        {PICKER_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            className="status-picker__option"
            disabled={offReason !== undefined}
            aria-describedby={offReason === undefined ? undefined : reasonId}
            onClick={() => onPick(status)}
          >
            {statusPickerLabel(status)}
            {status === current && <span className="status-picker__label"> {PICKER_TEXT.current}</span>}
          </button>
        ))}
      </div>
      {offReason !== undefined && (
        <p id={reasonId} className="status-picker__hint">
          {offReason}
        </p>
      )}
      <p className="status-picker__hint">
        {PICKER_TEXT.hint} <code>Error</code> and <code>Imminent</code> can be read but not set.
      </p>
    </div>
  );
}
