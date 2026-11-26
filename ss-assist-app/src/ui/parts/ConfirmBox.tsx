import type { EnvironmentName } from "../../domain/environments";

export const TYPED_REPLY_NOTE = "A typed reply never confirms. This button is the only thing that writes.";

// Only the enabled state carries a handler. A blocked box can never write.
export type ConfirmState =
  | { kind: "enabled"; onConfirm: () => void }
  | { kind: "blocked"; reason: string }
  | { kind: "confirmed" };

type ConfirmBoxProps = {
  count: number;
  environment: EnvironmentName;
  state: ConfirmState;
  // What the count counts. A scheme edit confirms steps: Save and Publish.
  unit?: "change" | "step";
};

// The box at the end of part 3. Its button is the only control that writes.
export function ConfirmBox({ count, environment, state, unit = "change" }: ConfirmBoxProps) {
  if (state.kind === "confirmed") {
    return (
      <div className="confirm-box confirm-box--confirmed">
        <span className="confirm-box__confirmed">Confirmed</span>
      </div>
    );
  }
  const enabled = state.kind === "enabled";
  // The label is one span. The button is a flex box, and a flex box drops the space at the end of a text run.
  const label = (
    <span>
      Confirm {count} {count === 1 ? unit : `${unit}s`} on <code>{environment}</code>
    </span>
  );
  return (
    <div className="confirm-box">
      <div className="confirm-box__row">
        {state.kind === "blocked" && <p className="confirm-box__reason">{state.reason}</p>}
        {enabled ? (
          <button type="button" className="primary-button" onClick={state.onConfirm}>
            {label}
          </button>
        ) : (
          <button type="button" className="confirm-button--blocked" disabled aria-disabled="true">
            {label}
          </button>
        )}
      </div>
      <p className="confirm-box__note">{TYPED_REPLY_NOTE}</p>
    </div>
  );
}
