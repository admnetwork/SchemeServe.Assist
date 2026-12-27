import { useId, type ReactNode } from "react";
import { REAL_EMAIL_ENVIRONMENTS, type EnvironmentName } from "../../domain/environments";

export const TYPED_REPLY_NOTE = "A typed reply never confirms. This button is the only thing that writes.";

// The email warning, from artboard C05. Core does not read sendAllEmailsTo, so the platform sends emails to the
// scheme's own recipients (CaseRecordCreationService.cs:2449-2496, R11). A new quote sends emails only when the
// scheme sets EmailOnCreation (CaseRecordCreationService.cs:2156-2210, slice 5 spec A8). The words fit a status change
// and a quote, and name no recipient. design/README.md records the difference from C05.
export function emailWarning(environment: EnvironmentName): string | null {
  return REAL_EMAIL_ENVIRONMENTS.has(environment)
    ? `On ${environment} the emails that the platform sends are real: they go to the scheme's own recipients, not to a test inbox.`
    : null;
}

// The box on live shows this text for each kind of write (slice 13 spec, "Writes on live").
const LIVE_NOTE = "This is live. The change affects real customers.";

// The live text for a button that writes and is not in this box, such as Continue of a stored write. Null elsewhere.
export function liveNote(environment: EnvironmentName): string | null {
  return environment === "live" ? LIVE_NOTE : null;
}

// Only the enabled state carries a handler. A blocked box can never write.
export type ConfirmState =
  | { kind: "enabled"; onConfirm: () => void }
  | { kind: "blocked"; reason: string }
  | { kind: "confirmed" };

// The Publish step of a scheme edit inside the box. It has no button: the one Confirm runs save, then publish.
export type PublishInBox = {
  // The number of the Publish step and the count of steps. The default is step 2 of 2, as in slice 2. A system id change
  // can have more steps, and on a hidden scheme Publish is the last step (slice 15 Task 13).
  n?: number;
  of?: number;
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

export type OtherStep = { n: number; name: string };

type ConfirmBoxProps = {
  count: number;
  environment: EnvironmentName;
  state: ConfirmState;
  // What the count counts. A scheme edit confirms steps: Save and Publish.
  unit?: "change" | "step";
  // For scheme work, as design A02 shows: what step 1 saves, in plain words, and the Publish step.
  save?: string;
  publish?: PublishInBox;
  // The other steps of scheme work, such as the move of the notes. The list above the box has their details.
  others?: readonly OtherStep[];
  // What the write does, in plain words, beside the button. A status change says that the rules run and where
  // documents and emails go (artboards C04 and C05).
  text?: ReactNode;
  // True when the write can make the platform send emails, such as a status change or a new quote. On labs,
  // beta, and live the box then adds the email warning after the text.
  emails?: boolean;
};

// The box at the end of part 3. Its button is the only control that writes.
// For scheme work it holds "Step 1 of N: save" with the button, then the Publish step, such as "Step 2 of 2: publish",
// with its include control.
// The build differs from A02 in one place: Publish has an include control, not a second button, because one Confirm
// runs save and then publish (spec "Decisions for this slice").
export function ConfirmBox({ count, environment, state, unit = "change", save, publish, others = [], text, emails = false }: ConfirmBoxProps) {
  const warning = emails ? emailWarning(environment) : null;
  const note = liveNote(environment);
  const live = note !== null;
  // A screen reader reads the live text with the button.
  const liveNoteId = useId();
  const describedBy = live ? liveNoteId : undefined;
  if (state.kind === "confirmed" && !live && save === undefined && publish === undefined && text === undefined && warning === null) {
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
        {live && (
          <div className="confirm-box__step">
            <p id={liveNoteId} className="confirm-box__step-text">
              {note}
            </p>
          </div>
        )}
        {save !== undefined && (
          <div className="confirm-box__step">
            <p className="confirm-box__step-title">{publish ? `Step 1 of ${publish.of ?? 2}: save` : "Save"}</p>
            <p className="confirm-box__step-text">{save}</p>
          </div>
        )}
        {(text !== undefined || warning !== null) && (
          <div className="confirm-box__step">
            <p className="confirm-box__step-text">
              {text}
              {text !== undefined && warning !== null && " "}
              {warning}
            </p>
          </div>
        )}
        {state.kind === "blocked" && <p className="confirm-box__reason">{state.reason}</p>}
        {state.kind === "confirmed" ? (
          <span className="confirm-box__confirmed">Confirmed</span>
        ) : enabled ? (
          <button type="button" className="primary-button" aria-describedby={describedBy} onClick={state.onConfirm}>
            {label}
          </button>
        ) : (
          <button type="button" className="confirm-button--blocked" disabled aria-disabled="true" aria-describedby={describedBy}>
            {label}
          </button>
        )}
      </div>
      {state.kind !== "confirmed" && <p className="confirm-box__note">{TYPED_REPLY_NOTE}</p>}
      {publish && (
        <>
          <OtherSteps steps={others.filter(({ n }) => n < (publish.n ?? 2))} of={publish.of ?? 2} />
          <PublishStep publish={publish} />
          <OtherSteps steps={others.filter(({ n }) => n > (publish.n ?? 2))} of={publish.of ?? 2} />
        </>
      )}
    </div>
  );
}

const OtherSteps = ({ steps, of }: { steps: readonly OtherStep[]; of: number }) =>
  steps.map(({ n, name }) => (
    <div key={n} className="confirm-box__publish">
      <p className="confirm-box__step-title">{`Step ${n} of ${of}: ${name.charAt(0).toLowerCase()}${name.slice(1)}`}</p>
    </div>
  ));

function PublishStep({ publish }: { publish: PublishInBox }) {
  const { n = 2, of = 2 } = publish;
  return (
    <div role="group" aria-label={`Step ${n}: Publish the saved set`} className="confirm-box__publish">
      <div className="confirm-box__publish-row">
        <div className="confirm-box__step">
          <p className="confirm-box__step-title">{`Step ${n} of ${of}: publish`}</p>
          <p className="confirm-box__step-text">{publish.text}</p>
          {publish.required !== undefined && <p className="confirm-box__step-text">{publish.required}</p>}
        </div>
        <span className="confirm-box__include">
          <label className="step-row__include">
            <input
              type="checkbox"
              aria-label={`Include step ${n}`}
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
