import { ratingChangeKey } from "../../domain/change/rating-names";
import type { StoredStep, StoredWritePlan } from "../../domain/change/write-plan-store";
import { ruleTestValueKey, textTokenKey, type StoredWriteRecord } from "../../domain/change/write-steps";
import { keyText } from "../../domain/notes/table";
import { WRITE_RESUME_TEXT } from "./write-resume";

// The lines of the panel of a write that did not finish: what Assist wrote, and what Continue writes.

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
export function recordLines(step: StoredStep): string[] {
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
export function continueLines(plan: StoredWritePlan): string[] {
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

export function stepLine(step: StoredStep): string {
  const state = step.included ? WRITE_RESUME_TEXT.state[step.state] : step.operation === "notes.move" ? WRITE_RESUME_TEXT.leftNotes : WRITE_RESUME_TEXT.leftOut;
  return `Step ${step.n}, ${WRITE_RESUME_TEXT.operation[step.operation]}: ${state}`;
}
