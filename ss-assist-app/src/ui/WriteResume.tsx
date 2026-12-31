import { useId } from "react";
import { ratingChangeKey } from "../domain/change/rating-names";
import { canLeaveNotes, continueKind, type StoredStep, type StoredWritePlan } from "../domain/change/write-plan-store";
import { ruleTestValueKey, textTokenKey, type StoredWriteRecord } from "../domain/change/write-steps";
import { keyText } from "../domain/notes/table";
import { liveNote } from "./parts/ConfirmBox";
import type { WritePlanEntry } from "../jobs/scheme/useWriteResume";
import { WRITE_RESUME_TEXT } from "../jobs/scheme/write-resume";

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
    case "note":
      return { id: record.n, label: `The note on ${keyText(record.from)}` };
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

// The exact change that Continue writes to one record, from the stored plan: the rule test values, the rating slot
// names, and the tokens, each before and after. The proposal can be gone after a reload, so the panel shows them.
function changeLines(record: StoredWriteRecord): string[] {
  switch (record.kind) {
    case "rule":
      return record.conditions.map((item) => `${ruleTestValueKey(record.ruleId, item.conditionId)}: ${item.before} to ${item.after}`);
    case "rating":
      return record.changes.map((change) => `${ratingChangeKey(record.ratingId, change)}: ${change.before} to ${change.after}`);
    case "endorsement":
    case "email-template": {
      const place = record.kind === "endorsement" ? "endorsements" : "email-templates";
      const id = record.kind === "endorsement" ? record.endorsementLibId : record.emailTemplateId;
      return record.fields.flatMap((field) => field.tokens.map((token, index) => `${textTokenKey(place, id, field.field, index + 1)}: ${token.before} to ${token.after}`));
    }
    case "note":
      return [`The note on ${keyText(record.from)} moves to ${keyText(record.to)}`];
    default:
      return [];
  }
}

// What Continue writes: the renames, then each step that is not done, with each record that does not have the new names
// yet.
function continueLines(plan: StoredWritePlan): string[] {
  const lines = plan.renames.map(({ from, to }) => WRITE_RESUME_TEXT.rename(from, to));
  for (const step of plan.steps) {
    if (!step.included || step.state === "done" || step.operation === "question-set.save") continue;
    if (step.operation === "question-set.publish") {
      lines.push(WRITE_RESUME_TEXT.publishLine);
      continue;
    }
    for (const record of step.records) {
      const named = recordLabel(record);
      const write = named ? step.results?.find((item) => item.id === named.id)?.write : undefined;
      if (write === "written" || write === "new names") continue;
      lines.push(...changeLines(record));
    }
  }
  return lines;
}

function stepLine(step: StoredStep): string {
  const state = step.included ? WRITE_RESUME_TEXT.state[step.state] : step.operation === "notes.move" ? WRITE_RESUME_TEXT.leftNotes : WRITE_RESUME_TEXT.leftOut;
  return `Step ${step.n}, ${WRITE_RESUME_TEXT.operation[step.operation]}: ${state}`;
}

type Props = {
  entry: WritePlanEntry;
  messages?: ReadonlyMap<number, string>;
  continuing: boolean;
  // True when another run goes, or the session cannot write. The buttons are then off.
  off: boolean;
  onContinue: () => void;
  // The person gives up the move of the notes. Only this button does it.
  onLeaveNotes: () => void;
  onDismiss: () => void;
};

export function WriteResume({ entry, messages, continuing, off, onContinue, onLeaveNotes, onDismiss }: Props) {
  const { plan, notStored } = entry;
  const kind = continueKind(plan);
  const canContinue = kind === "continue" || kind === "check-save";
  const offersLeave = canLeaveNotes(plan);
  const changes = canContinue ? continueLines(plan) : [];
  // The live text, when the button can write. A screen reader reads it with the button.
  const note = canContinue && !off ? liveNote(plan.environment) : null;
  const noteId = useId();
  return (
    <section className="write-resume" aria-label={WRITE_RESUME_TEXT.heading} data-clarity-mask="true">
      <h3>{WRITE_RESUME_TEXT.heading}</h3>
      <p>{WRITE_RESUME_TEXT.lead}</p>
      {notStored && <p role="note">{WRITE_RESUME_TEXT.notStored}</p>}
      {kind === "before-save" && <p role="note">{plan.saveUnclear ? WRITE_RESUME_TEXT.saveUnclear : WRITE_RESUME_TEXT.beforeSave}</p>}
      {kind === "check-save" && <p role="note">{WRITE_RESUME_TEXT.saveCheck}</p>}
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
      {changes.length > 0 && (
        <section aria-label={WRITE_RESUME_TEXT.changesHeading}>
          <h4>{WRITE_RESUME_TEXT.changesHeading}</h4>
          <ul>
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {continuing && <p role="status">{WRITE_RESUME_TEXT.continuing}</p>}
      {offersLeave && <p>{WRITE_RESUME_TEXT.leaveNotesNote}</p>}
      <p>{WRITE_RESUME_TEXT.dismissNote}</p>
      {note !== null && <p id={noteId}>{note}</p>}
      <div className="write-resume__actions">
        {canContinue && (
          <button type="button" className="small-button" aria-describedby={note !== null ? noteId : undefined} onClick={onContinue} disabled={off || continuing}>
            {WRITE_RESUME_TEXT.continue}
          </button>
        )}
        {offersLeave && (
          <button type="button" className="small-button" aria-describedby={note !== null ? noteId : undefined} onClick={onLeaveNotes} disabled={off || continuing}>
            {WRITE_RESUME_TEXT.leaveNotes}
          </button>
        )}
        <button type="button" className="small-button" onClick={onDismiss} disabled={off || continuing}>
          {WRITE_RESUME_TEXT.dismiss}
        </button>
      </div>
    </section>
  );
}
