import type { ReactNode } from "react";
import type { EnvironmentName } from "../../domain/environments";

export const TYPED_REPLY_NOTE = "A typed reply never confirms. This button is the only thing that writes.";

// Only the enabled state carries a handler. A blocked box can never write.
export type ConfirmState =
  | { kind: "enabled"; onConfirm: () => void }
  | { kind: "blocked"; reason: string }
  | { kind: "confirmed" };

// Step 2 of a scheme edit, Publish, inside the box. It has no button: the one Confirm runs save, then publish.
export type PublishInBox = {
  // What Publish does, in plain words.
  text: string;
  included: boolean;
  // True after Confirm, because the run already used the choice.
  locked: boolean;
  // Why the change needs Publish. Then the step stays included, and its include control is disabled.
  required?: string;
  onInclude: (included: boolean) => void;
  // "Included" or "Left out" before Confirm, and the result of the step after it. kind is the modifier of the label.
  state: { label: string; kind: string };
  // The Debug detail: the target, the risk groups, and the notes.
  detail?: ReactNode;
};

type ConfirmBoxProps = {
  count: number;
  environment: EnvironmentName;
  state: ConfirmState;
  // What the count counts. A scheme edit confirms steps: Save and Publish.
  unit?: "change" | "step";
  // For scheme work, as design A02 shows: what step 1 saves, in plain words, and step 2, Publish.
  save?: string;
  publish?: PublishInBox;
  // What the write does, in plain words, beside the button. A status change says that the rules run and where
  // documents and emails go (artboards C04 and C05).
  text?: ReactNode;
};

// The box at the end of part 3. Its button is the only control that writes.
// For scheme work it holds "Step 1 of 2: save" with the button, then "Step 2 of 2: publish" with its include control.
// The build differs from A02 in one place: Publish has an include control, not a second button, because one Confirm
// runs save and then publish (spec "Decisions for this slice").
export function ConfirmBox({ count, environment, state, unit = "change", save, publish, text }: ConfirmBoxProps) {
  if (state.kind === "confirmed" && save === undefined && publish === undefined && text === undefined) {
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
    <div className={state.kind === "confirmed" ? "confirm-box confirm-box--confirmed" : "confirm-box"}>
      <div className="confirm-box__row">
        {save !== undefined && (
          <div className="confirm-box__step">
            <p className="confirm-box__step-title">{publish ? "Step 1 of 2: save" : "Save"}</p>
            <p className="confirm-box__step-text">{save}</p>
          </div>
        )}
        {text !== undefined && (
          <div className="confirm-box__step">
            <p className="confirm-box__step-text">{text}</p>
          </div>
        )}
        {state.kind === "blocked" && <p className="confirm-box__reason">{state.reason}</p>}
        {state.kind === "confirmed" ? (
          <span className="confirm-box__confirmed">Confirmed</span>
        ) : enabled ? (
          <button type="button" className="primary-button" onClick={state.onConfirm}>
            {label}
          </button>
        ) : (
          <button type="button" className="confirm-button--blocked" disabled aria-disabled="true">
            {label}
          </button>
        )}
      </div>
      {state.kind !== "confirmed" && <p className="confirm-box__note">{TYPED_REPLY_NOTE}</p>}
      {publish && <PublishStep publish={publish} />}
    </div>
  );
}

function PublishStep({ publish }: { publish: PublishInBox }) {
  return (
    <div role="group" aria-label="Step 2: Publish the saved set" className="confirm-box__publish">
      <div className="confirm-box__publish-row">
        <div className="confirm-box__step">
          <p className="confirm-box__step-title">Step 2 of 2: publish</p>
          <p className="confirm-box__step-text">{publish.text}</p>
          {publish.required !== undefined && <p className="confirm-box__step-text">{publish.required}</p>}
        </div>
        <span className="confirm-box__include">
          <label className="step-row__include">
            <input
              type="checkbox"
              aria-label="Include step 2"
              checked={publish.required !== undefined || publish.included}
              disabled={publish.locked || publish.required !== undefined}
              onChange={(event) => publish.onInclude(event.target.checked)}
            />
            <span aria-hidden="true">Include</span>
          </label>
          <span className={`state-label state-label--${publish.state.kind}`}>{publish.state.label}</span>
        </span>
      </div>
      {publish.detail}
    </div>
  );
}
