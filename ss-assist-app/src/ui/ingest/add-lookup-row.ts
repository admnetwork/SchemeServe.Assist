import { NOT_SENT_FAILURES, type ApiClient } from "../../client/api";
import { coreMessage } from "../../client/core-message";
import { addLookupValue, readDataLookup, type DataLookupRecord } from "../../client/data-lookups";
import { ReadStoppedError } from "../../client/retry";
import { StaleSessionError } from "../../client/session";
import { lookupValues, missingValues, tableIssue, valueIssue, valuesCsv, type TableIssue, type ValueIssue } from "../../domain/ingest/lookup-row";
import { sameRows } from "../../domain/notes/read-back";
import { failureText } from "../../jobs/step-failure";

// The read and the save of one new value of a data lookup (docs/specs/idea/add-lookup-row.md). It works as the save of a
// note does (../notes/save-note.ts): read each row, send one write at most, then read each row again. The rows give the
// result, not the answer to the write. Core has no version check, so a write of another person between the read and the
// write is lost. Nic accepts that risk (2026-12-30).

const TABLE_ISSUE_TEXT: Record<TableIssue, string> = {
  columns: "This lookup has more than one column, and Assist does not know the other values of the row. Add the row in SchemeServe.",
  type: "The values of this lookup are not text, so Assist does not write to it. Add the row in SchemeServe.",
  "no-rows": "SchemeServe gave no rows for this lookup, so Assist does not write to it. Another person can have a write in progress. Read the list again.",
  "bad-row": "Assist cannot read each row of this lookup, so it does not write to it. Add the row in SchemeServe.",
};

const VALUE_ISSUE_TEXT: Record<ValueIssue, string> = {
  empty: "Type the new value.",
  same: "The list has this value already. Choose it in the list.",
  bracket: 'The platform refuses an answer that has the character "]". Use another text.',
  placeholder: "This text is a prompt, so it never shows as an option. Use another text.",
  "too-long": "The value is too long for a lookup.",
  characters: "This lookup cannot store one of the characters. Use another text.",
};

export const LOOKUP_ROW_TEXT = {
  open: "Add a value to this list",
  reading: "Reading the list.",
  saving: "Assist adds the value and reads the list again.",
  again: "Read the list again",
  cancel: "Cancel",
  download: "Download the list that Assist sent",
  value: (label: string) => `New value for ${label}`,
  now: (name: string, id: number, count: number, value: string) => `Data lookup "${name}" (id ${id}) has ${count} rows. After Confirm, it has ${count + 1}. The new row is "${value}".`,
  shared: "Each scheme that uses this lookup gets the value. Do not add client data.",
  slash: 'The platform refuses an answer that has the character "/" (R25). You can add the value, but the check will fail.',
  added: (value: string) => `Assist added "${value}" to this list.`,
  changed: "The lookup changed after Assist read it, so Assist sent nothing. Look at the new counts, then confirm again.",
  noAccess: "SchemeServe does not let you change this lookup. Ask a master user of the account.",
  noRead: "Assist could not read the lookup.",
  notSent: "Assist did not send the change, because this session cannot write now.",
  refused: "SchemeServe refused the change. The list did not change.",
  unknown: "Assist did not get a clear answer from SchemeServe. The value is not in the list now, but SchemeServe can still add it. Read the list again.",
  readBackFailed: "Assist sent the change, but it could not read the list again. SchemeServe may have the value. Read the list again.",
  differs: (count: number) => `SchemeServe does not have the list that Assist sent. ${count === 0 ? "The columns are different." : `${count} ${count === 1 ? "value is" : "values are"} missing.`} Download the file, then look at the lookup in SchemeServe.`,
} as const;

export const valueIssueText = (record: DataLookupRecord, value: string): string | undefined => {
  const issue = valueIssue(record, value);
  return issue && VALUE_ISSUE_TEXT[issue];
};

export type LookupRead = { ok: true; record: DataLookupRecord } | { ok: false; text: string };
export type ValuesFile = { name: string; bytes: Uint8Array; type: string };
export type SaveRowResult =
  // values are the values of the lookup now, from the read-back.
  | { state: "added"; value: string; record: DataLookupRecord }
  // The lookup is not the one that the person saw. Nothing was sent.
  | { state: "changed"; record: DataLookupRecord }
  // SchemeServe does not have the value.
  | { state: "not-saved"; text: string }
  // The person must read the list again before the next try. file is null when no row is lost.
  | { state: "unclear"; text: string; file: ValuesFile | null };

// Each row of the lookup, when Assist can add a row to it.
export async function readForRow(api: ApiClient, id: number): Promise<LookupRead> {
  try {
    const read = await readDataLookup(api, id);
    if (!read.ok) {
      if (read.kind === "http" && read.status === 403) return { ok: false, text: LOOKUP_ROW_TEXT.noAccess };
      const kind = read.kind === "unstable-order" ? "incomplete" : read.kind;
      return { ok: false, text: `${LOOKUP_ROW_TEXT.noRead} ${failureText(kind, "status" in read ? read.status : undefined)}` };
    }
    const issue = tableIssue(read.data);
    return issue === undefined ? { ok: true, record: read.data } : { ok: false, text: TABLE_ISSUE_TEXT[issue] };
  } catch (error) {
    const ended = error instanceof StaleSessionError || error instanceof ReadStoppedError;
    return { ok: false, text: ended ? `${LOOKUP_ROW_TEXT.noRead} ${failureText("session-ended", undefined)}` : LOOKUP_ROW_TEXT.noRead };
  }
}

const sameColumns = (a: DataLookupRecord, b: DataLookupRecord) => JSON.stringify(a.columns) === JSON.stringify(b.columns);

// Add one value after the Confirm of the person. shown is the lookup that the person saw.
export async function saveLookupRow(api: ApiClient, shown: DataLookupRecord, typed: string): Promise<SaveRowResult> {
  const value = typed.trim();
  const id = shown.dataLookupId;
  const before = await readForRow(api, id);
  if (!before.ok) return { state: "not-saved", text: before.text };
  const { record } = before;
  if (record.displayName !== shown.displayName || !sameColumns(record, shown) || !sameRows(record.rows, shown.rows)) return { state: "changed", record };
  const issue = valueIssueText(record, value);
  if (issue !== undefined) return { state: "not-saved", text: issue };

  let refusal: string | undefined;
  let isClear = false;
  try {
    const answer = await addLookupValue(api, record, value);
    if (answer.ok) isClear = true;
    else if (NOT_SENT_FAILURES.has(answer.kind)) return { state: "not-saved", text: LOOKUP_ROW_TEXT.notSent };
    else if (answer.kind === "http" && answer.status === 403) refusal = LOOKUP_ROW_TEXT.noAccess;
    else if (answer.kind === "http" && answer.status !== undefined && answer.status >= 400 && answer.status < 500 && answer.status !== 401 && answer.status !== 408) {
      refusal = `${LOOKUP_ROW_TEXT.refused} ${("body" in answer && coreMessage(answer.body)) || ""}`.trim();
    }
  } catch {
    // The session ended or changed after the send, so the answer is not clear.
  }

  const old = lookupValues(record);
  const sent = [...old, value];
  const file: ValuesFile = { name: `lookup-${id}.csv`, bytes: new TextEncoder().encode(valuesCsv(record.columns[0], sent)), type: "text/csv" };
  let back: Awaited<ReturnType<typeof readDataLookup>>;
  try {
    back = await readDataLookup(api, id);
  } catch {
    return { state: "unclear", text: LOOKUP_ROW_TEXT.readBackFailed, file };
  }
  if (!back.ok) return { state: "unclear", text: [refusal, LOOKUP_ROW_TEXT.readBackFailed].filter(Boolean).join(" "), file };
  const now = lookupValues(back.data);
  const missing = missingValues(sent, now);
  if (missing.length === 0 && sameColumns(record, back.data)) return { state: "added", value, record: back.data };
  if (missingValues(old, now).length === 0 && sameColumns(record, back.data) && !isClear) {
    return refusal === undefined ? { state: "unclear", text: LOOKUP_ROW_TEXT.unknown, file: null } : { state: "not-saved", text: refusal };
  }
  return { state: "unclear", text: LOOKUP_ROW_TEXT.differs(missing.length), file };
}
