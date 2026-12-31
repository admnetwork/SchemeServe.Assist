import { useId } from "react";
import { ACCESS_TEXT, statusAccess, type AccessRecord } from "../../domain/case/status-access";
import { statusPickerLabel, type TargetStatus } from "../../domain/case/statuses";
import { OFF_TEXT } from "../../jobs/off";

// The status picker of the open case, artboard C03. It offers the statuses that the access group of the user can set
// (status-access.ts), in the order of C03. An administrator gets all 10. A status that the record does not permit is off, with
// the reason. Error and Imminent can be read but never set, so they are not offered. A pick only builds a proposal. Nothing is
// written until the person presses Confirm in it.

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
  others: "An administrator can set the other statuses.",
  none: "Your access group cannot set a status. An administrator can.",
  hint: "Picking a status builds a proposal with one step. Nothing is written until you press Confirm in it.",
  busy: OFF_TEXT.status,
} as const;

type StatusPickerProps = {
  // The latest record. Its status is null when the record holds no status text.
  record: AccessRecord;
  accessGroup: string | undefined;
  onPick: (target: TargetStatus) => void;
  // A reason that turns the picker off for now, such as a Confirm run.
  offReason?: string;
};

export function StatusPicker({ record, accessGroup, onPick, offReason }: StatusPickerProps) {
  const reasonId = useId();
  const current = record.status;
  const all = PICKER_ORDER.map((status) => ({ status, access: statusAccess(accessGroup, record, status) }));
  const choices: { status: TargetStatus; stop?: string }[] = all.flatMap(({ status, access }) => (access.ok ? [{ status }] : access.cause === "record" ? [{ status, stop: access.reason }] : []));
  const unknown = all.some(({ access }) => !access.ok && access.reason === ACCESS_TEXT.unknownGroup);
  return (
    <div role="group" aria-label={PICKER_TEXT.title} className="status-picker">
      <div className="status-picker__head">
        <span className="status-picker__title">{PICKER_TEXT.title}</span>
        <span className="status-picker__label">{PICKER_TEXT.now}</span>
        <span className="find-case__tag">{current ?? PICKER_TEXT.notKnown}</span>
      </div>
      <div className="status-picker__options">
        {choices.map(({ status, stop }) => (
          <button
            key={status}
            type="button"
            className="status-picker__option"
            disabled={offReason !== undefined || stop !== undefined}
            aria-describedby={stop !== undefined ? `${reasonId}-${PICKER_ORDER.indexOf(status)}` : offReason === undefined ? undefined : reasonId}
            onClick={() => onPick(status)}
          >
            {statusPickerLabel(status)}
            {status === current && <span className="status-picker__label"> {PICKER_TEXT.current}</span>}
          </button>
        ))}
      </div>
      {choices.map(
        ({ status, stop }) =>
          stop !== undefined && (
            <p key={status} className="status-picker__hint">
              {statusPickerLabel(status)}: <span id={`${reasonId}-${PICKER_ORDER.indexOf(status)}`}>{stop}</span>
            </p>
          ),
      )}
      {choices.length < all.length && <p className="status-picker__hint">{unknown ? ACCESS_TEXT.unknownGroup : choices.length === 0 ? PICKER_TEXT.none : PICKER_TEXT.others}</p>}
      {offReason !== undefined && (
        <p id={reasonId} className="status-picker__hint">
          {offReason}
        </p>
      )}
      {choices.length > 0 && (
        <p className="status-picker__hint">
          {PICKER_TEXT.hint} <code>Error</code> and <code>Imminent</code> can be read but not set.
        </p>
      )}
    </div>
  );
}
