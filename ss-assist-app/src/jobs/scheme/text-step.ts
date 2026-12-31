import { NOT_SENT_FAILURES, type ApiClient, type ApiResult, type ErrorTextResult } from "../../client/api";
import { coreMessage } from "../../client/core-message";
import { getEmailTemplate, patchEmailTemplateTokens } from "../../client/email-templates";
import { getEndorsement, patchEndorsementTokens } from "../../client/library";
import type { TextPatchOp } from "../../client/text-patch";
import type { TextPlace } from "../../domain/change/text-tokens";
import { contentHash } from "../../domain/change/content-hash";
import { applyTokenEdits, storedWriteRecord, textFieldKey, type HashedTextField, type RecordResult, type StoredWriteStep, type WriteStep } from "../../domain/change/write-steps";
import type { ReadBackRow } from "../../domain/proposal";
import { stopWrite } from "./step-records";
import type { StepOutcome } from "../useConfirm";

// The endorsement step and the email template step of a scheme edit, slice 15 Task 9. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 9. The step runner in useConfirm calls it after Confirm,
// after the set save. It has the shape of the rules step (rule-step.ts).
// For each record of the step, one at a time:
// 1. Read the record with GET /endorsements/{id} or GET /emails/templates/{id}.
// 2. Compare each field of the plan with the record, by a content hash (slice 15 Task 12). A field with the hash after
//    has the new text already, and is skipped. A field without the hash before is not the text of the proposal. It
//    stops the step, and Assist writes nothing to that record. Assist applies the token edits to the text that it read,
//    and the result must have the hash after. Assist does not write a default email template of SchemeServe, because
//    Core makes a new template for it (client/email-templates.ts).
// 3. Send one PATCH with a test of the text that it read and a replace with the new text, for each changed field. When
//    the record changed after the read, the test fails, and Core writes nothing.
// 4. Read the record again. Each field of the plan must have the new text, and each other field must stay as the first
//    read gave it.
// A failure stops the step. The message says which records Assist wrote and which it did not write. Nothing here sends
// a PATCH twice.

// The step works on the stored form of the plan: a hash of each field before and after, and the token edits. A step of
// the plan in memory also keeps the whole text before and after, and the first run compares the exact text.
type TextRecord = { recordId: number; fields: (HashedTextField & { beforeText?: string; afterText?: string })[] };

const PLACE = {
  endorsements: {
    label: "Endorsement",
    one: "endorsement",
    many: "endorsements",
    // The other fields of the record. Each one must stay the same.
    others: ["title", "body", "type", "identifier", "insurerId", "schemeId"],
    read: getEndorsement,
    patch: patchEndorsementTokens,
  },
  "email-templates": {
    label: "Email template",
    one: "email template",
    many: "email templates",
    others: ["subject", "body", "bodyJson", "displayName", "emailTemplateType", "schemeId"],
    read: getEmailTemplate,
    patch: patchEmailTemplateTokens,
  },
} as const satisfies Record<
  TextPlace,
  {
    label: string;
    one: string;
    many: string;
    others: readonly string[];
    read: (api: ApiClient, id: number) => Promise<ApiResult<Record<string, unknown>>>;
    patch: (api: ApiClient, id: number, ops: readonly TextPatchOp[]) => Promise<ErrorTextResult<unknown>>;
  }
>;

export const TEXT_STEP_TEXT = {
  done: (place: TextPlace) => `Assist changed the system id tokens of the ${PLACE[place].many}. Each ${PLACE[place].one} reads back with the new system ids.`,
  stopped: (place: TextPlace) =>
    `Assist stopped the ${PLACE[place].many} step at the first ${PLACE[place].one} that failed. It did not write the ${PLACE[place].many} after that ${PLACE[place].one}.`,
  written: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: Assist changed the tokens. The ${PLACE[place].one} reads back with the new system ids.`,
  skipped: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: the ${PLACE[place].one} has the new system ids already, so Assist did not write it.`,
  notWritten: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: Assist did not write this ${PLACE[place].one}.`,
  readFailed: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: Assist could not read the ${PLACE[place].one} from SchemeServe, so it did not write it.`,
  changed: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: the text changed after the proposal, so Assist did not write the ${PLACE[place].one}.`,
  systemTemplate: (id: number) => `Email template ${id}: this is a default template of SchemeServe. A change makes a new template, so Assist did not write it. Change it by hand.`,
  notSent: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: Assist did not send the change, because this session cannot write now.`,
  refused: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: SchemeServe refused the change. Assist did not write this ${PLACE[place].one}.`,
  unknown: (place: TextPlace, id: number) => `${PLACE[place].label} ${id}: Assist did not get a clear answer from SchemeServe. SchemeServe may have changed the ${PLACE[place].one}.`,
  readBackFailed: (place: TextPlace, id: number) =>
    `${PLACE[place].label} ${id}: Assist sent the change, but it could not read the ${PLACE[place].one} back. SchemeServe may have changed the ${PLACE[place].one}.`,
  differs: (place: TextPlace, id: number) =>
    `${PLACE[place].label} ${id}: SchemeServe changed the ${PLACE[place].one}, but it does not read back with the new system ids. Each difference is in the table below.`,
} as const;

// What occurred to one record, as in the rules step.
type RecordOutcome =
  | { kind: "written" }
  | { kind: "skipped" }
  | { kind: "stop"; line: string; state: "not run" | "failed" | "outcome unknown"; rows?: ReadBackRow[] };

async function readRecord(api: ApiClient, place: TextPlace, id: number): Promise<Record<string, unknown> | undefined> {
  try {
    const read = await PLACE[place].read(api, id);
    return read.ok ? read.data : undefined;
  } catch {
    return undefined;
  }
}

function patchFailure(place: TextPlace, id: number, result: Exclude<ErrorTextResult<unknown>, { ok: true }>): RecordOutcome {
  if (NOT_SENT_FAILURES.has(result.kind)) return { kind: "stop", line: TEXT_STEP_TEXT.notSent(place, id), state: "not run" };
  if (result.kind === "http" && result.status !== undefined && result.status >= 400 && result.status < 500) {
    const message = "body" in result ? coreMessage(result.body) : null;
    return { kind: "stop", line: message ? `${TEXT_STEP_TEXT.refused(place, id)} ${message}` : TEXT_STEP_TEXT.refused(place, id), state: "failed" };
  }
  return { kind: "stop", line: TEXT_STEP_TEXT.unknown(place, id), state: "outcome unknown" };
}

async function writeRecord(api: ApiClient, place: TextPlace, record: TextRecord): Promise<RecordOutcome> {
  const { recordId: id } = record;
  const first = await readRecord(api, place, id);
  if (first === undefined) return { kind: "stop", line: TEXT_STEP_TEXT.readFailed(place, id), state: "not run" };
  if (place === "email-templates" && (first.isDefaultSystemTemplate === true || first.masterAccountId === 0)) {
    return { kind: "stop", line: TEXT_STEP_TEXT.systemTemplate(id), state: "not run" };
  }
  const ops: TextPatchOp[] = [];
  // The new text of each field that the step writes.
  const planned = new Map<string, string>();
  for (const { field, beforeHash, afterHash, tokens, beforeText, afterText } of record.fields) {
    const current = first[field];
    if (typeof current !== "string") return { kind: "stop", line: TEXT_STEP_TEXT.changed(place, id), state: "not run" };
    let after: string | undefined;
    if (beforeText !== undefined && afterText !== undefined) {
      if (current === afterText) continue;
      if (current !== beforeText) return { kind: "stop", line: TEXT_STEP_TEXT.changed(place, id), state: "not run" };
      after = afterText;
    } else {
      const hash = contentHash(current);
      if (hash === afterHash) continue;
      if (hash !== beforeHash) return { kind: "stop", line: TEXT_STEP_TEXT.changed(place, id), state: "not run" };
      after = applyTokenEdits(current, tokens);
      if (after === undefined || contentHash(after) !== afterHash) return { kind: "stop", line: TEXT_STEP_TEXT.changed(place, id), state: "not run" };
    }
    planned.set(field, after);
    ops.push({ op: "test", path: `/${field}`, value: current }, { op: "replace", path: `/${field}`, value: after });
  }
  if (ops.length === 0) return { kind: "skipped" };

  let sent: ErrorTextResult<unknown>;
  try {
    sent = await PLACE[place].patch(api, id, ops);
  } catch {
    return { kind: "stop", line: TEXT_STEP_TEXT.unknown(place, id), state: "outcome unknown" };
  }
  if (!sent.ok) return patchFailure(place, id, sent);

  const back = await readRecord(api, place, id);
  if (back === undefined) return { kind: "stop", line: TEXT_STEP_TEXT.readBackFailed(place, id), state: "outcome unknown" };
  const rows: ReadBackRow[] = [];
  for (const [field, after] of planned) {
    if (back[field] !== after) rows.push({ field: textFieldKey(place, id, field), intended: after, readBack: back[field], matches: false });
  }
  // Each other field of the record must stay as the first read gave it. A field of the plan that had the new text
  // already must keep it too.
  for (const field of PLACE[place].others) {
    if (planned.has(field)) continue;
    if (JSON.stringify(back[field]) !== JSON.stringify(first[field])) rows.push({ field: textFieldKey(place, id, field), intended: first[field], readBack: back[field], matches: false });
  }
  if (rows.length > 0) return { kind: "stop", line: TEXT_STEP_TEXT.differs(place, id), state: "failed", rows };
  return { kind: "written" };
}

// The records of the step, with the place of the step.
function recordsOf(given: WriteStep | StoredWriteStep): { place: TextPlace; records: TextRecord[] } {
  const place: TextPlace = given.operation === "endorsements.update" ? "endorsements" : "email-templates";
  const kind = place === "endorsements" ? "endorsement" : "email-template";
  const records = given.records.flatMap((original): TextRecord[] => {
    const record = storedWriteRecord(original);
    if (record.kind !== kind || (record.kind !== "endorsement" && record.kind !== "email-template")) return [];
    if (original.kind !== "endorsement" && original.kind !== "email-template") return [];
    const recordId = record.kind === "endorsement" ? record.endorsementLibId : record.emailTemplateId;
    const fields = record.fields.map((field, index) => {
      const text = original.fields[index];
      return "before" in text ? { ...field, beforeText: text.before, afterText: text.after } : field;
    });
    return [{ recordId, fields }];
  });
  return { place, records };
}

// Run the endorsement step or the email template step of the plan. The states are those of the rules step: "not run"
// when nothing was written, "failed" when Core refused a change or a record does not read back, and "outcome unknown"
// when Assist cannot tell if Core changed a record.
// The outcome gives what the step did to each record.
export async function textStep({ api, step }: { api: ApiClient; step: WriteStep | StoredWriteStep }): Promise<StepOutcome> {
  const { place, records } = recordsOf(step);
  const lines: string[] = [];
  const results: RecordResult[] = [];
  let written = 0;
  for (const [index, record] of records.entries()) {
    const result = await writeRecord(api, place, record);
    if (result.kind === "written") {
      written += 1;
      lines.push(TEXT_STEP_TEXT.written(place, record.recordId));
      results.push({ id: record.recordId, write: "written" });
      continue;
    }
    if (result.kind === "skipped") {
      lines.push(TEXT_STEP_TEXT.skipped(place, record.recordId));
      results.push({ id: record.recordId, write: "new names" });
      continue;
    }
    lines.push(result.line, ...records.slice(index + 1).map((item) => TEXT_STEP_TEXT.notWritten(place, item.recordId)));
    results.push({ id: record.recordId, write: stopWrite(result) }, ...records.slice(index + 1).map((item): RecordResult => ({ id: item.recordId, write: "not written" })));
    const message = [TEXT_STEP_TEXT.stopped(place), ...lines].join("\n");
    if (result.rows) return { state: "failed", message, check: "differs", readBack: result.rows, records: results };
    // A stop before any write is "not run" only when no earlier record was written.
    return { state: result.state === "not run" && written > 0 ? "failed" : result.state, message, records: results };
  }
  return { state: "done", message: [TEXT_STEP_TEXT.done(place), ...lines].join("\n"), check: "matches", records: results };
}
