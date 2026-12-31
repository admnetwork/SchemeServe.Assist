import { NOT_SENT_FAILURES, type ApiClient } from "../../client/api";
import { createRating, getRating, listRatingIds } from "../../client/ratings";
import {
  applyRatingChanges,
  parseRatingRead,
  ratingChangeKey,
  ratingContentHash,
  ratingLimits,
  type RatingBody,
  type RatingChange,
  type RatingRead,
} from "../../domain/change/rating-names";
import type { RecordResult, RecordWrite, StoredWriteStep, WriteRecord, WriteStep } from "../../domain/change/write-steps";
import type { ReadBackRow } from "../../domain/proposal";
import { stopWrite } from "./step-records";
import type { StepOutcome } from "../useConfirm";

// The ratings step of a scheme edit, slice 15 Task 8. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 8.
// Contract: docs/core-contract-questions.md, question 28. The step runner in useConfirm calls it after Confirm, after
// the set save, because the post checks the names against the last saved set (RatingsApi/BLL/RatingsService.cs:83).
// For each rating of the step, one at a time:
// 1. Read the rating with GET /ratings/{id}. A rating with the new system ids is skipped. A rating whose content hash
//    differs from the plan before stops the step. The step applies the changes of the plan to the read, and the result
//    must have the content hash of the plan after. The plan holds no rating body (write-steps.ts). A rating that is not live is skipped only when a newer live rating with the same
//    scheme, insurer, risk group, and record type has the planned content: an earlier run wrote it.
// 2. Read the ratings list again, and each newer rating of the scheme. Core deletes the newest live rating of the same
//    scheme, insurer, and risk group, of any record type (RatingsApi/DAL/RatingsDb.cs:309-345). The delete runs after the
//    commit, outside the transaction (RatingsService.cs:40-58). So a newer rating with the same key stops the step:
//    either an earlier post wrote it and the old rating is still live, or the post can delete the wrong rating.
// 3. Post the planned body with POST /ratings/ and take the new id from the response.
// 4. Read the new rating back, and compare its content with the plan.
// 5. Read the old rating again. It must not be live.
// A failure stops the step. The message says which ratings Assist wrote and which it did not write. Nothing here posts a
// rating twice.

type RatingRecord = Extract<WriteRecord, { kind: "rating" }>;

export const RATING_STEP_TEXT = {
  done: "Assist changed the system ids in the ratings. Each new rating reads back with the new system ids.",
  stopped: "Assist stopped the ratings step at the first rating that failed. It did not write the ratings after that rating.",
  written: (old: number, next: number) => `Rating ${old}: Assist posted the rating with the new system ids as rating ${next}. SchemeServe deleted rating ${old}.`,
  skipped: (id: number) => `Rating ${id}: the rating has the new system ids already, so Assist did not post it.`,
  alreadyWritten: (old: number, next: number) => `Rating ${old}: rating ${next} has the new system ids already, and rating ${old} is not live, so Assist did not post it.`,
  notWritten: (id: number) => `Rating ${id}: Assist did not write this rating.`,
  readFailed: (id: number) => `Rating ${id}: Assist could not read the rating from SchemeServe, so it did not post the rating.`,
  gone: (id: number) => `Rating ${id}: the rating is not live, and Assist found no rating with the new system ids. Assist did not post the rating.`,
  changed: (id: number) => `Rating ${id}: the rating changed after the proposal, so Assist did not post the rating.`,
  limits: (id: number) => `Rating ${id}: Assist cannot rebuild the rating exactly from the read, so it did not post the rating.`,
  listFailed: (id: number) => `Rating ${id}: Assist could not read the ratings of the scheme, so it did not post the rating.`,
  otherLive: (id: number, other: number) =>
    `Rating ${id}: rating ${other} has the same scheme, insurer, and risk group. A Core defect can make the post delete the wrong rating, so Assist did not post the rating.`,
  writtenOldLive: (old: number, next: number) =>
    `Rating ${old}: Assist wrote rating ${next} with the new system ids, but rating ${old} is still live. Both ratings are live. Assist does not post this rating again. Check the ratings of the scheme in SchemeServe.`,
  notSent: (id: number) => `Rating ${id}: Assist did not send the rating, because this session cannot write now.`,
  refused: (id: number) => `Rating ${id}: SchemeServe refused the rating. Assist did not write this rating.`,
  unknown: (id: number) => `Rating ${id}: Assist did not get a clear answer from SchemeServe. SchemeServe may have written a new rating.`,
  readBackFailed: (old: number, next: number) => `Rating ${old}: Assist posted the rating as rating ${next}, but it could not read rating ${next} back. Check the ratings of the scheme in SchemeServe.`,
  differs: (old: number, next: number) => `Rating ${old}: SchemeServe wrote rating ${next}, but it does not read back with the new system ids. Each difference is in the table below.`,
  oldNotChecked: (old: number, next: number) =>
    `Rating ${old}: Assist wrote rating ${next} with the new system ids, but it could not read rating ${old} to check that SchemeServe deleted it.`,
} as const;

type RatingResult =
  | { kind: "written"; line: string }
  | { kind: "skipped"; line: string; written: boolean }
  | { kind: "stop"; line: string; state: "not run" | "failed" | "outcome unknown"; rows?: ReadBackRow[]; write?: RecordWrite };

type Read = { kind: "read"; read: RatingRead } | { kind: "gone" } | { kind: "failed" };

async function readRating(api: ApiClient, id: number): Promise<Read> {
  let result: Awaited<ReturnType<typeof getRating>>;
  try {
    result = await getRating(api, id);
  } catch {
    return { kind: "failed" };
  }
  if (!result.ok) return result.kind === "http" && result.status === 404 ? { kind: "gone" } : { kind: "failed" };
  const read = parseRatingRead(result.data);
  return read && read.ratingId === id ? { kind: "read", read } : { kind: "failed" };
}

function sameKey(body: RatingBody, record: RatingRecord): boolean {
  return body.schemeId === record.schemeId && body.insurerId === record.insurerId && body.riskGroupId === record.riskGroupId;
}

// Each live rating of the scheme with an id above the old id and the same scheme, insurer, and risk group. Undefined
// when a read failed.
async function newerSameKey(api: ApiClient, record: RatingRecord): Promise<RatingRead[] | undefined> {
  let list: Awaited<ReturnType<typeof listRatingIds>>;
  try {
    list = await listRatingIds(api, record.schemeId);
  } catch {
    return undefined;
  }
  if (!list.ok) return undefined;
  const found: RatingRead[] = [];
  for (const id of [...list.data].filter((item) => item > record.ratingId).sort((a, b) => a - b)) {
    const other = await readRating(api, id);
    if (other.kind === "failed") return undefined;
    if (other.kind === "read" && sameKey(other.read.body, record)) found.push(other.read);
  }
  return found;
}

// True when a rating is the planned new rating: the same record type and the planned content.
function isPlanned(read: RatingRead, record: RatingRecord): boolean {
  return read.body.recordType === record.recordType && ratingContentHash(read.body) === record.afterHash;
}

// The text of a change place in a field, or undefined when the field has no such place.
function slotText(field: string, change: RatingChange): string | undefined {
  const { slot } = change;
  if (slot.kind === "after-colon") {
    const at = field.indexOf(":");
    return at < 0 ? undefined : field.slice(at + 1);
  }
  if (slot.kind === "part") return field.split("|")[slot.part]?.split("[")[0];
  return [...field.matchAll(/\[([^[\]]+)\]/g)][slot.n]?.[0];
}

// The read-back rows of a new rating that differs from the plan: each changed field by its place, or one row for the
// other values.
function differences(record: RatingRecord, back: RatingBody): ReadBackRow[] {
  const rows: ReadBackRow[] = [];
  for (const change of record.changes) {
    const row = back.tables[change.table]?.rows[change.row];
    const item = (change.item === "condition" ? row?.conditions : row?.actions)?.[change.index];
    const field = item?.[change.field];
    const value = typeof field === "string" ? slotText(field, change) : undefined;
    if (value !== change.after) rows.push({ field: ratingChangeKey(record.ratingId, change), intended: change.after, readBack: value, matches: false });
  }
  if (rows.length === 0) rows.push({ field: `Rating ${record.ratingId} / other values`, intended: "no change", readBack: "changed", matches: false });
  return rows;
}

async function writeRating(api: ApiClient, record: RatingRecord): Promise<RatingResult> {
  const { ratingId } = record;
  const first = await readRating(api, ratingId);
  if (first.kind === "failed") return { kind: "stop", line: RATING_STEP_TEXT.readFailed(ratingId), state: "not run" };
  if (first.kind === "gone") {
    const newer = await newerSameKey(api, record);
    if (newer === undefined) return { kind: "stop", line: RATING_STEP_TEXT.listFailed(ratingId), state: "not run" };
    const written = newer.find((read) => isPlanned(read, record));
    if (written) return { kind: "skipped", line: RATING_STEP_TEXT.alreadyWritten(ratingId, written.ratingId), written: true };
    return { kind: "stop", line: RATING_STEP_TEXT.gone(ratingId), state: "not run" };
  }
  const hash = ratingContentHash(first.read.body);
  if (hash === record.afterHash) return { kind: "skipped", line: RATING_STEP_TEXT.skipped(ratingId), written: false };
  if (hash !== record.beforeHash) return { kind: "stop", line: RATING_STEP_TEXT.changed(ratingId), state: "not run" };
  if (ratingLimits(first.read).length > 0) return { kind: "stop", line: RATING_STEP_TEXT.limits(ratingId), state: "not run" };
  const after = applyRatingChanges(first.read.body, record.changes);
  if (after === undefined || ratingContentHash(after) !== record.afterHash) return { kind: "stop", line: RATING_STEP_TEXT.changed(ratingId), state: "not run" };

  const newer = await newerSameKey(api, record);
  if (newer === undefined) return { kind: "stop", line: RATING_STEP_TEXT.listFailed(ratingId), state: "not run" };
  const written = newer.find((read) => isPlanned(read, record));
  if (written) return { kind: "stop", line: RATING_STEP_TEXT.writtenOldLive(ratingId, written.ratingId), state: "failed", write: "differs" };
  if (newer.length > 0) return { kind: "stop", line: RATING_STEP_TEXT.otherLive(ratingId, newer[0].ratingId), state: "not run" };

  let sent: Awaited<ReturnType<typeof createRating>>;
  try {
    sent = await createRating(api, after);
  } catch {
    return { kind: "stop", line: RATING_STEP_TEXT.unknown(ratingId), state: "outcome unknown" };
  }
  if (!sent.ok) {
    if (sent.kind === "invalid") {
      const messages = sent.issues.map((issue) => issue.message).join(" ");
      return { kind: "stop", line: messages ? `${RATING_STEP_TEXT.refused(ratingId)} ${messages}` : RATING_STEP_TEXT.refused(ratingId), state: "failed" };
    }
    if (NOT_SENT_FAILURES.has(sent.kind)) return { kind: "stop", line: RATING_STEP_TEXT.notSent(ratingId), state: "not run" };
    if (sent.kind === "http" && sent.status !== undefined && sent.status >= 400 && sent.status < 500) {
      return { kind: "stop", line: RATING_STEP_TEXT.refused(ratingId), state: "failed" };
    }
    return { kind: "stop", line: RATING_STEP_TEXT.unknown(ratingId), state: "outcome unknown" };
  }
  const newId = sent.data.id;

  const back = await readRating(api, newId);
  if (back.kind !== "read") return { kind: "stop", line: RATING_STEP_TEXT.readBackFailed(ratingId, newId), state: "outcome unknown" };
  if (!isPlanned(back.read, record)) {
    return { kind: "stop", line: RATING_STEP_TEXT.differs(ratingId, newId), state: "failed", rows: differences(record, back.read.body) };
  }

  const old = await readRating(api, ratingId);
  if (old.kind === "read") return { kind: "stop", line: RATING_STEP_TEXT.writtenOldLive(ratingId, newId), state: "failed", write: "differs" };
  if (old.kind === "failed") return { kind: "stop", line: RATING_STEP_TEXT.oldNotChecked(ratingId, newId), state: "outcome unknown" };
  return { kind: "written", line: RATING_STEP_TEXT.written(ratingId, newId) };
}

// Run the ratings step of the plan. The step runner gives "not run" when nothing was written, "failed" when Core refused
// a rating, a rating does not read back, or an old rating is still live, and "outcome unknown" when Assist cannot tell
// if Core wrote a rating.
// The step can come from the plan in memory or from the stored plan (slice 15 Task 12). Both hold the same rating
// records. The outcome gives what the step did to each rating.
export async function ratingStep({ api, step }: { api: ApiClient; step: WriteStep | StoredWriteStep }): Promise<StepOutcome> {
  const records = step.records.filter((record): record is RatingRecord => record.kind === "rating");
  const lines: string[] = [];
  const results: RecordResult[] = [];
  let written = 0;
  for (const [index, record] of records.entries()) {
    const result = await writeRating(api, record);
    if (result.kind !== "stop") {
      // A rating that an earlier run wrote counts as written, so that a later stop does not read as "nothing written".
      if (result.kind === "written" || result.written) written += 1;
      lines.push(result.line);
      results.push({ id: record.ratingId, write: result.kind === "written" ? "written" : "new names" });
      continue;
    }
    lines.push(result.line, ...records.slice(index + 1).map((item) => RATING_STEP_TEXT.notWritten(item.ratingId)));
    results.push({ id: record.ratingId, write: stopWrite(result) }, ...records.slice(index + 1).map((item): RecordResult => ({ id: item.ratingId, write: "not written" })));
    const message = [RATING_STEP_TEXT.stopped, ...lines].join("\n");
    if (result.rows) return { state: "failed", message, check: "differs", readBack: result.rows, records: results };
    // A stop before any write is "not run" only when no earlier rating was written.
    return { state: result.state === "not run" && written > 0 ? "failed" : result.state, message, records: results };
  }
  return { state: "done", message: [RATING_STEP_TEXT.done, ...lines].join("\n"), check: "matches", records: results };
}
