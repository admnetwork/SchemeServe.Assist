import { NOT_SENT_FAILURES, type ApiClient, type ApiFailureKind } from "../../client/api";
import { coreMessage } from "../../client/core-message";
import { createDataLookup, findDataLookups, readDataLookup, replaceNotesLookup, type DataLookupRecord } from "../../client/data-lookups";
import { ReadStoppedError } from "../../client/retry";
import { StaleSessionError } from "../../client/session";
import { noteOf, putNote, type SchemeItems } from "../../domain/notes/items";
import { foldKey, itemKey, type Note } from "../../domain/notes/note";
import { differenceTexts, notesCsv, notesFileName, sameRows, tableDifferences, type TableDifference } from "../../domain/notes/read-back";
import { noteIssueText, notesLookupName, notesTable, readNotes, sameNotes, type NotesTable } from "../../domain/notes/table";
import type { NotesRead } from "../../domain/scheme-doc/types";
import { failureText, type StepFailureKind } from "../../jobs/step-failure";

// The read and the save of the notes of a scheme (slice 13 Task 27). Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "How a note is saved". The note editor calls saveNote after its own
// Confirm. Core is at 8274e3ec7. DL is SchemeServe.DataLookupsApi.
//
// PUT /datalookups/{id} replaces the whole table, so a fault can remove the notes of other persons. So:
// 1. Each save reads every row first. When the read is not complete, or the row of the item changed, it writes nothing.
// 2. The new table comes from that read, with the one changed row.
// 3. One save sends one write at most. Nothing here sends a write again.
// 4. After each write that SchemeServe got, also a refused one, the save finds the lookup by its name and reads every
//    row. The rows give the result, not the answer to the write. Core writes the file of the lookup before the table
//    (DL/DAL/DataLookupData.cs:66-70), so the file can hold rows that Core refused. The save never reads that file.
// Core has no version check, so a save of another person between the read and the write is lost. When two saves run at
// the same time, they also use one temporary table (DL/DAL/DataLookupDb.cs:402-443).

export const SAVE_NOTE_TEXT = {
  saved: "SchemeServe saved the note. Assist read each note back, and each one is correct.",
  savedUnclear: "SchemeServe gave no clear answer to the save. Assist read each note back, and the note is saved.",
  conflict: "The note changed after you opened it, so Assist did not save. Compare the two texts, then confirm again.",
  needsSet: "Assist did not read the question set, so it cannot save a note on a page or a question. Load the scheme again.",
  notSent: "Assist did not send the save, because this session cannot write now. Nothing was saved.",
  refused: "SchemeServe refused the save. The notes did not change.",
  refusedOnly: "SchemeServe refused the save.",
  notMaster:
    "This scheme has no notes yet, and SchemeServe refused to create the data lookup for them. A possible cause is that only a master user can create a data lookup. Ask a master user of the account to save the first note.",
  noAccess: "SchemeServe does not let you read the data lookups of this account. The notes of a scheme are in a data lookup, so ask a master user of the account.",
  unknown: "Assist did not get a clear answer from SchemeServe. The note is not there now, but SchemeServe can still save it. Load the notes again before you save.",
  readBackFailed: "Assist sent the save, but it could not read the notes back. SchemeServe may have saved the note. Load the notes again before you save.",
  differs:
    "SchemeServe does not have the same notes as Assist sent. Another person can have saved at the same time.\n1. Download the file. It holds all notes as Assist sent them. It does not have a newer change of another person.\n2. Load the notes again, then compare them with the file.",
  more: (count: number) => (count === 1 ? "There is 1 more difference." : `There are ${count} more differences.`),
  readFailed: "Assist could not read all the notes.",
  unexpected: "An error in Assist stopped the read. Load the notes again.",
  renamed: "The name of the data lookup of the notes changed during the read, so Assist did not use it. Load the notes again.",
  // The save of another person can show this state for a moment, between the drop and the rename of the table.
  noTable: (name: string, id: number) =>
    `The data lookup "${name}" (id ${id}) has no columns, so Assist does not write to it. Another person can have a save in progress. Load the notes again first. If the message stays, SchemeServe can have lost the table. Then correct the lookup in SchemeServe.`,
  noRows: (name: string, id: number) =>
    `The data lookup "${name}" (id ${id}) has no rows, so notes can be lost. Another person can have a save in progress. Load the notes again first. If the message stays, Assist does not save a note until a person corrects or deletes this lookup in SchemeServe. After a delete, the next save creates a new lookup.`,
  wrongLookup: (name: string, id: number) => `Assist cannot use the data lookup "${name}" (id ${id}).`,
  twoLookups: (name: string, used: number, others: readonly number[]) =>
    `SchemeServe has ${others.length + 1} data lookups with the name "${name}". Assist uses the one with the lowest id, ${used}. It does not use ${others.join(", ")}.`,
} as const;

// The whole table that the save wanted, as a file for the person. downloadFile in src/jobs/download.ts takes the three.
export type NotesFile = { name: string; bytes: Uint8Array; type: string };

// The most differences that a message names. The message gives the count of the others, and differences has them all.
const DIFFERENCE_LINES = 10;

// warning is a text for the person, or null. It names a second lookup of the same name, or a lookup with no rows.
export type LoadedNotes = { ok: true; lookupId: number | null; notes: Note[]; warning: string | null } | NotRead;
// failure is the read that failed. It is absent when the read passed, and the lookup is not one that Assist can use.
type NotRead = { ok: false; message: string; failure?: { kind: StepFailureKind | "unstable-order" | "unexpected"; status?: number } };

export type SaveNoteResult = { message: string; warning: string | null } & (
  // notes are all the notes, from the read-back.
  | { state: "saved"; notes: Note[] }
  // The row of the item changed after the editor opened. current is the note now, or null when it is gone. Nothing was sent.
  | { state: "conflict"; current: Note | null }
  // SchemeServe does not have the change. file is null when the save stopped before it had the whole table.
  | { state: "not-saved"; file: NotesFile | null }
  // Assist cannot tell if SchemeServe has the change, or will have it.
  // sent are all the notes of the table that Assist sent, so the caller can compare them with a later load.
  | { state: "unknown"; file: NotesFile; sent: Note[] }
  // The table is not the one that Assist sent.
  | { state: "differs"; differences: TableDifference[]; file: NotesFile; sent: Note[] }
);

// opened is the note that the editor showed when it opened: noteOf of the notes of loadNotes, or null. note is the new
// note. items are the items of the scheme, and items.schemeId names the lookup.
export type SaveNoteInput = { api: ApiClient; items: SchemeItems; opened: Note | null; note: Note };

type Found = { record: DataLookupRecord | null; warning: string | null };
type FoundResult = ({ ok: true } & Found) | NotRead;

function readFailure(result: { kind: StepFailureKind | "unstable-order"; status?: number }): NotRead {
  const failure = { kind: result.kind, ...(result.status === undefined ? {} : { status: result.status }) };
  if (result.kind === "http" && result.status === 403) return { ok: false, message: SAVE_NOTE_TEXT.noAccess, failure };
  const kind = result.kind === "unstable-order" ? "incomplete" : result.kind;
  return { ok: false, message: `${SAVE_NOTE_TEXT.readFailed} ${failureText(kind, result.status)}`, failure };
}

// The lookup of the notes with every row, or a null record when the scheme has none. Core's search finds a part of a
// name, so "scheme 41" also finds "scheme 410". Only the exact name counts.
async function findLookup(api: ApiClient, schemeId: number): Promise<FoundResult> {
  const name = notesLookupName(schemeId);
  try {
    const list = await findDataLookups(api, name);
    if (!list.ok) return readFailure(list);
    const [id, ...others] = list.data.filter(({ displayName }) => displayName === name).map(({ dataLookupId }) => dataLookupId).sort((a, b) => a - b);
    if (id === undefined) return { ok: true, record: null, warning: null };
    const read = await readDataLookup(api, id);
    if (!read.ok) return readFailure(read);
    // Another person can change the name between the two reads. Then the id no longer names the notes of this scheme.
    if (read.data.displayName !== name) return { ok: false, message: SAVE_NOTE_TEXT.renamed };
    return { ok: true, record: read.data, warning: others.length === 0 ? null : SAVE_NOTE_TEXT.twoLookups(name, id, others) };
  } catch (error) {
    // Only these two say that the session ended or changed during the read. Another error is a fault with a kind of its own, so
    // that nobody signs out for it. It is not thrown, because a save must give the file of the notes after its write.
    if (error instanceof StaleSessionError || error instanceof ReadStoppedError) return readFailure({ kind: "session-ended" });
    return { ok: false, message: `${SAVE_NOTE_TEXT.readFailed} ${SAVE_NOTE_TEXT.unexpected}`, failure: { kind: "unexpected" } };
  }
}

type LoadResult = { ok: true; found: Found; notes: Note[] } | NotRead;

async function load(api: ApiClient, schemeId: number): Promise<LoadResult> {
  const found = await findLookup(api, schemeId);
  if (!found.ok) return found;
  if (found.record === null) return { ok: true, found, notes: [] };
  const { dataLookupId: id, displayName, columns } = found.record;
  if (columns.length === 0) return { ok: false, message: SAVE_NOTE_TEXT.noTable(displayName, id) };
  const read = readNotes(found.record);
  if (!read.ok) return { ok: false, message: [SAVE_NOTE_TEXT.wrongLookup(displayName, id), ...read.issues.map(noteIssueText)].join("\n") };
  return { ok: true, found, notes: read.notes };
}

// Assist never writes a table with no rows. So the notes were lost, or a person removed the rows. By the code of Core, two
// saves at the same time can do it: the second save makes the shared temporary table again, with no rows, and the first
// save renames it (DL/DAL/DataLookupDb.cs:403-406, :436-440, :556-557).
const hasNoRows = ({ rows }: DataLookupRecord) => rows.length === 0;

const lines = (...texts: string[]) => texts.filter((text) => text !== "").join("\n");

const warningOf = ({ record, warning }: Found): string | null =>
  lines(warning ?? "", record !== null && hasNoRows(record) ? SAVE_NOTE_TEXT.noRows(record.displayName, record.dataLookupId) : "") || null;

// The notes of a scheme. A scheme with no lookup has no notes, and lookupId is then null.
export async function loadNotes(api: ApiClient, schemeId: number): Promise<LoadedNotes> {
  const loaded = await load(api, schemeId);
  if (!loaded.ok) return loaded;
  return { ok: true, lookupId: loaded.found.record?.dataLookupId ?? null, notes: loaded.notes, warning: warningOf(loaded.found) };
}

// The lookup as SchemeServe sent it, for the scheme facts (../scheme-doc/read-facts.ts). The facts check the columns and the rows.
export async function readNotesLookup(api: ApiClient, schemeId: number): Promise<NotesRead> {
  const found = await findLookup(api, schemeId);
  if (!found.ok) return { ok: false, ...(found.failure ?? { kind: "bad-notes-lookup" }), text: found.message };
  const warning = warningOf(found);
  return { ok: true, data: { lookup: found.record, ...(warning === null ? {} : { warning }) } };
}

// What the answer to the write says. "refused" is a 4xx other than 401 and 408. "unclear" is no answer, a 5xx, a 401
// after the send, a 408, or a 200 that Assist cannot read.
type Answer = { kind: "ok" | "unclear" } | { kind: "not-sent" } | { kind: "refused"; status: number; reason: string };

function failedAnswer({ kind, status }: { kind: ApiFailureKind; status?: number }, reason: string): Answer {
  if (NOT_SENT_FAILURES.has(kind)) return { kind: "not-sent" };
  if (kind === "http" && status !== undefined && status >= 400 && status < 500 && status !== 408) return { kind: "refused", status, reason };
  return { kind: "unclear" };
}

async function write(api: ApiClient, schemeId: number, record: DataLookupRecord | null, table: NotesTable): Promise<Answer> {
  try {
    if (record === null) {
      const made = await createDataLookup(api, { displayName: notesLookupName(schemeId), organiseDirectory: null, ...table });
      if (made.ok) return { kind: "ok" };
      if (made.kind === "invalid") return { kind: "refused", status: 400, reason: made.issues.map(({ message }) => message).join(" ") };
      return failedAnswer(made, "");
    }
    // The directory goes back as the read gave it. The name is the one that findLookup matched.
    const replaced = await replaceNotesLookup(api, record.dataLookupId, schemeId, { displayName: record.displayName, organiseDirectory: record.organiseDirectory, ...table });
    if (replaced.ok) return { kind: "ok" };
    return failedAnswer(replaced, "body" in replaced ? (coreMessage(replaced.body) ?? "") : "");
  } catch {
    // The session ended or changed after the send.
    return { kind: "unclear" };
  }
}

// Save one note after the Confirm of the person.
export async function saveNote({ api, items, opened, note }: SaveNoteInput): Promise<SaveNoteResult> {
  const { schemeId } = items;
  const stop = (message: string, warning: string | null = null): SaveNoteResult => ({ state: "not-saved", message, file: null, warning });
  // Without the question set, noteOf cannot find a note whose system id differs only in case.
  if (items.set === null && (note.item.kind === "question" || note.item.kind === "page")) return stop(SAVE_NOTE_TEXT.needsSet);

  const before = await load(api, schemeId);
  if (!before.ok) return stop(before.message);
  const { record } = before.found;
  if (record !== null && hasNoRows(record)) return stop(SAVE_NOTE_TEXT.noRows(record.displayName, record.dataLookupId), before.found.warning);
  const current = noteOf(before.notes, note.item, items) ?? null;
  if (!sameNotes(current === null ? [] : [current], opened === null ? [] : [opened])) {
    return { state: "conflict", current, message: SAVE_NOTE_TEXT.conflict, warning: before.found.warning };
  }
  return writeNotes(api, schemeId, before, putNote(before.notes, note, items), [itemKey(note.item)]);
}

// The result of a write of the whole table.
export type WriteNotesResult = Exclude<SaveNoteResult, { state: "conflict" }>;

// Send all the notes as one table, read them back, and compare each cell. before is the load that sent comes from, with no other
// request between them. keys are the keys of the notes that changed, so that a message names their differences first.
async function writeNotes(api: ApiClient, schemeId: number, before: Extract<LoadResult, { ok: true }>, sent: Note[], keys: readonly string[]): Promise<WriteNotesResult> {
  const { record } = before.found;
  const built = notesTable(sent);
  if (!built.ok) return { state: "not-saved", message: lines(...built.issues.map(noteIssueText)), file: null, warning: before.found.warning };
  const { table } = built;
  const file: NotesFile = { name: notesFileName(schemeId), bytes: new TextEncoder().encode(notesCsv(table)), type: "text/csv" };

  const answer = await write(api, schemeId, record, table);
  if (answer.kind === "not-sent") return { state: "not-saved", message: SAVE_NOTE_TEXT.notSent, file, warning: before.found.warning };

  // A refusal and its reason come first in each message that is not only on the refusal.
  const refusal = answer.kind === "refused" ? `${SAVE_NOTE_TEXT.refusedOnly} ${answer.reason}`.trim() : "";
  const back = await findLookup(api, schemeId);
  if (!back.ok) return { state: "unknown", message: lines(refusal, SAVE_NOTE_TEXT.readBackFailed, back.message), file, sent, warning: before.found.warning };
  const { warning } = back;
  const differences = back.record === null ? null : tableDifferences(table, back.record);
  if (back.record !== null && differences?.length === 0) {
    const read = readNotes(back.record);
    if (read.ok) return { state: "saved", notes: read.notes, message: answer.kind === "ok" ? SAVE_NOTE_TEXT.saved : SAVE_NOTE_TEXT.savedUnclear, warning };
  }
  // The table is as it was before the write: no lookup, or the same lookup with the same columns and rows.
  const isUnchanged =
    record === null || back.record === null
      ? record === back.record
      : record.dataLookupId === back.record.dataLookupId && JSON.stringify(record.columns) === JSON.stringify(back.record.columns) && sameRows(record.rows, back.record.rows);
  if (isUnchanged && answer.kind === "refused") {
    // Core refuses a create of a user who is not a master user (BaseApi/Controllers/CrudController.cs:158-161).
    if (record === null && answer.status === 403) return { state: "not-saved", message: SAVE_NOTE_TEXT.notMaster, file, warning };
    return { state: "not-saved", message: `${SAVE_NOTE_TEXT.refused} ${answer.reason}`.trim(), file, warning };
  }
  if (isUnchanged && answer.kind === "unclear") return { state: "unknown", message: SAVE_NOTE_TEXT.unknown, file, sent, warning };
  // The lookup is gone when back.record is null, so each row is missing.
  const found = differences ?? table.rows.map(({ items: [row] }): TableDifference => ({ kind: "row-missing", row }));
  // The message names the first differences only, so those of the changed rows come first.
  const changed = new Set(keys.map(foldKey));
  const isSavedRow = (difference: TableDifference) => "row" in difference && changed.has(foldKey(difference.row));
  const all = [...found.filter(isSavedRow), ...found.filter((difference) => !isSavedRow(difference))];
  // The table can change after a refusal too, by the save of another person.
  const texts = differenceTexts(all, sent);
  const more = texts.length > DIFFERENCE_LINES ? SAVE_NOTE_TEXT.more(texts.length - DIFFERENCE_LINES) : "";
  return { state: "differs", message: lines(refusal, SAVE_NOTE_TEXT.differs, ...texts.slice(0, DIFFERENCE_LINES), more), differences: all, file, sent, warning };
}

// Change all the notes in one write. change gets the notes as they are now, and gives the notes to send, or why there is no write.
// "not-read": the read before the write failed, or it gave no rows, as while SchemeServe replaces the table. So nobody knows what the notes are now.
// The save of a renamed system id uses it (move-notes.ts). It reads before each write, so a second run never sends old notes.
export async function changeNotes<Why extends string>(
  api: ApiClient,
  schemeId: number,
  change: (notes: readonly Note[]) => { notes: Note[]; keys: readonly string[] } | Why,
): Promise<WriteNotesResult | { state: "no-write"; why: Why } | { state: "not-read"; message: string }> {
  const before = await load(api, schemeId);
  if (!before.ok) return { state: "not-read", message: before.message };
  const { record } = before.found;
  if (record !== null && hasNoRows(record)) return { state: "not-read", message: SAVE_NOTE_TEXT.noRows(record.displayName, record.dataLookupId) };
  const next = change(before.notes);
  return typeof next === "string" ? { state: "no-write", why: next } : writeNotes(api, schemeId, before, next.notes, next.keys);
}
