import { continueKind, type StoredStep } from "../domain/change/write-plan-store";
import type { StoredWriteRecord } from "../domain/change/write-steps";
import type { WritePlanEntry } from "./useWriteResume";
import { WRITE_RESUME_TEXT } from "./write-resume";

// The panel of a write that did not finish, slice 15 Task 12. It shows each step of the stored plan, with what Assist
// wrote to each record and what it did not write. The person can continue the write from the step that stopped, or
// dismiss it. Only these buttons start a continue or a dismiss. The plan holds ids and names only, so the panel shows no
// case or client data.

function recordLabel(record: StoredWriteRecord): { id: number; label: string } | undefined {
  switch (record.kind) {
    case "rule":
      return { id: record.ruleId, label: `Rule ${record.ruleId}` };
    case "rating":
      return { id: record.ratingId, label: `Rating ${record.ratingId}` };
    case "endorsement":
      return { id: record.endorsementLibId, label: `Endorsement ${record.endorsementLibId}` };
    case "email-template":
      return { id: record.emailTemplateId, label: `Email template ${record.emailTemplateId}` };
    default:
      return undefined;
  }
}

// One line for each record of the step. A step with no results wrote nothing, unless it is done.
function recordLines(step: StoredStep): string[] {
  return step.records.flatMap((record) => {
    const named = recordLabel(record);
    if (!named) return [];
    const result = step.results?.find((item) => item.id === named.id);
    const write = result?.write ?? (step.state === "done" ? "written" : step.state === "running" ? "unknown" : "not written");
    return [`${named.label}: ${WRITE_RESUME_TEXT.write[write]}`];
  });
}

function stepLine(step: StoredStep): string {
  const state = step.included ? WRITE_RESUME_TEXT.state[step.state] : WRITE_RESUME_TEXT.leftOut;
  return `Step ${step.n}, ${WRITE_RESUME_TEXT.operation[step.operation]}: ${state}`;
}

type Props = {
  entry: WritePlanEntry;
  messages?: ReadonlyMap<number, string>;
  continuing: boolean;
  // True when another run goes, or the session cannot write. The buttons are then off.
  off: boolean;
  onContinue: () => void;
  onDismiss: () => void;
};

export function WriteResume({ entry, messages, continuing, off, onContinue, onDismiss }: Props) {
  const { plan, notStored } = entry;
  const kind = continueKind(plan);
  const save = plan.steps.find((step) => step.operation === "question-set.save");
  const saveUnclear = save?.state === "running" || save?.state === "outcome unknown";
  return (
    <section className="write-resume" aria-label={WRITE_RESUME_TEXT.heading} data-clarity-mask="true">
      <h3>{WRITE_RESUME_TEXT.heading}</h3>
      <p>{WRITE_RESUME_TEXT.lead}</p>
      {notStored && <p role="note">{WRITE_RESUME_TEXT.notStored}</p>}
      {kind === "before-save" && <p role="note">{WRITE_RESUME_TEXT.beforeSave}</p>}
      {kind === "before-save" && saveUnclear && <p role="note">{WRITE_RESUME_TEXT.saveUnknown}</p>}
      <ol className="write-resume__steps">
        {plan.steps.map((step) => {
          const lines = recordLines(step);
          const message = messages?.get(step.n);
          return (
            <li key={step.n}>
              <span>{stepLine(step)}</span>
              {message !== undefined && <p className="write-resume__message">{message}</p>}
              {lines.length > 0 && (
                <ul>
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {continuing && <p role="status">{WRITE_RESUME_TEXT.continuing}</p>}
      <p>{WRITE_RESUME_TEXT.dismissNote}</p>
      <div className="write-resume__actions">
        {kind === "continue" && (
          <button type="button" className="small-button" onClick={onContinue} disabled={off || continuing}>
            {WRITE_RESUME_TEXT.continue}
          </button>
        )}
        <button type="button" className="small-button" onClick={onDismiss} disabled={off || continuing}>
          {WRITE_RESUME_TEXT.dismiss}
        </button>
      </div>
    </section>
  );
}
