import type { ReactNode } from "react";
import type { Step, StepResult } from "../../domain/proposal";
import type { StepBoxes } from "../../jobs/submission/quote-words";
import { RESULT_LABEL } from "../SchemeEditParts";

// The parts of a write step of a submission (slice 19 Task 13, artboards S06 and S10).

export const STEP_TEXT = {
  included: "Included",
  leftOut: "Left out",
  include: (n: number) => `Include step ${n}`,
  required: (n: number) => `Include step ${n}. The proposal always has this step.`,
} as const;

// The control at the end of a step: a switch before the result, and the state of the result after it. Without onChange, the
// person cannot leave out the step.
type StepStateProps = { n: number; included: boolean; locked: boolean; result: StepResult | undefined; onChange?: (included: boolean) => void };

function StepState({ n, included, locked, result, onChange }: StepStateProps) {
  if (result) return <span className={`state-label state-label--${result.state.replace(" ", "-")}`}>{RESULT_LABEL[result.state]}</span>;
  return (
    <label className="step-row__include">
      <input
        type="checkbox"
        className="switch"
        aria-label={onChange ? STEP_TEXT.include(n) : STEP_TEXT.required(n)}
        checked={included}
        disabled={locked || onChange === undefined}
        onChange={(event) => onChange?.(event.target.checked)}
      />
      <span aria-hidden="true">{included ? STEP_TEXT.included : STEP_TEXT.leftOut}</span>
    </label>
  );
}

type StepCardProps = Omit<StepStateProps, "n"> & { step: Step; label: string; children: ReactNode };

export function StepCard({ step, label, included, children, ...state }: StepCardProps) {
  return (
    <li className={included ? "step-row" : "step-row step-row--left-out"} aria-label={`Step ${step.n}: ${label}`}>
      <div className="step-row__head">
        <span className="step-row__n">{step.n}</span>
        <span className="step-row__label">{label}</span>
        <span className="step-row__state">
          <StepState n={step.n} included={included} {...state} />
        </span>
      </div>
      {children}
    </li>
  );
}

function Box({ title, lines }: { title: string; lines: readonly string[] }) {
  return (
    <div role="group" aria-label={title} className="step-boxes__side">
      <p className="step-boxes__title">{title}</p>
      <ul className="step-boxes__lines">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

// What is there before and after the step, side by side.
export function BeforeAfter({ boxes }: { boxes: StepBoxes }) {
  return (
    <div className="step-boxes">
      <Box title="Before" lines={boxes.before} />
      <Box title="After" lines={boxes.after} />
    </div>
  );
}
