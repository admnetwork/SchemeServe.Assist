import { NOT_SENT_FAILURES, type ApiClient, type ApiFailureKind, type ApiResult } from "../../client/api";
import { releaseEditLock, takeEditLock, type EditLock, type LockOwner, type TakeLockResult } from "../../client/edit-lock";
import { publishQuestionSet, saveQuestionSet, type SaveIssue, type SaveResult } from "../../client/question-sets";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import { getQuestionSet, getScheme } from "../../client/schemes";
import { sameJson } from "../../domain/change/diff";
import { compareReadBack } from "../../domain/change/read-back";
import type { WritePlan } from "../../domain/change/write-steps";
import { findUnknownFields, parseQuestionSet } from "../../domain/question-set/parse";
import type { RiskGroupRecord } from "../../domain/change/insurers";
import type { ReadBackRow } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import type { OpenBase } from "./scheme-edit-proposal";
import type { RunNotes, StepOutcome } from "../useConfirm";
import { schemeHidden } from "./useOpenScheme";
import { OFF_TEXT } from "../off";

// The steps of a scheme edit. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop", Apply.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 9 (save) and Task 10 (publish). The step runner in
// useConfirm calls them after Confirm.

// The results of the steps in plain words.
export const SAVE_TEXT = {
  changed: "The saved set changed after the load.",
  rereadFailed: "Assist could not read the saved set again, so it did not save.",
  notSent: "Assist did not send the save, because this session cannot write now. Nothing was saved.",
  refused: "SchemeServe refused the save. Nothing was saved.",
  unknown: "Assist did not get a clear answer from SchemeServe. SchemeServe may have saved the set. Load the scheme again to see the saved set.",
  timeout: "SchemeServe did not answer within 2 minutes. SchemeServe may have saved the set. Load the scheme again to see the saved set.",
  matches: "SchemeServe saved the set. The read-back matches the new set.",
  differs: "SchemeServe saved the set, but the read-back does not match the new set. Each difference is in the table below.",
  olderBase: "This proposal starts from an earlier load of the scheme. Send the request again.",
  wait: OFF_TEXT.confirmRuns,
  reload: "Load the scheme again before a new save.",
  unknownField: "SchemeServe sent a field that Assist does not know, so Assist does not save, to keep that field.",
  // Slice 15 Task 13, review O1: the Disabled flag gives the place of Publish in a system id change.
  visibilityChanged: "The visibility of the scheme changed after the open. Open the scheme again, then send the request again. Nothing was saved.",
  schemeRereadFailed: "Assist could not read the scheme again, so it did not save.",
} as const;

// The client refuses these before it sends the call, so SchemeServe did not get the save. See NOT_SENT_FAILURES in
// src/client/api.ts.
const NOT_SENT: ReadonlySet<ApiFailureKind> = NOT_SENT_FAILURES;

function savedText(allowed: number): string {
  if (allowed === 0) return SAVE_TEXT.matches;
  const count = allowed === 1 ? "1 difference is a known change" : `${allowed} differences are known changes`;
  return `${SAVE_TEXT.matches} ${count} that SchemeServe makes on a save.`;
}

// Core's errors, one on each line under the fixed first line. The UI shows them as plain text only.
function refusedText(issues: readonly SaveIssue[]): string {
  return [SAVE_TEXT.refused, ...issues.map((issue) => (issue.name ? `${issue.name}: ${issue.message}` : issue.message))].join("\n");
}

// The check of the risk group record after Publish, for a risk group insurer change: the name of the risk group and
// the insurer id that the saved set gives it. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15.
export type InsurerCheck = { riskGroup: string; insurerId: number };

// What step 1 needs to save: the open base that the proposal used, and the new set. In memory only.
// insurerCheck is present only for a risk group insurer change. Step 2 then reads the risk group records.
// writePlan is the write as a list of steps (write-steps.ts). The steps after Publish, such as the rules, come from it.
// schemeHidden is the Disabled flag that the write plan of a system id change used (slice 15 Task 13). Step 1 reads the
// scheme record again and stops when the flag changed. Undefined for each other change.
export type PendingSave = { base: OpenBase; newSet: QuestionSet; insurerCheck?: InsurerCheck; writePlan?: WritePlan; schemeHidden?: boolean };

// The edit lock of the question set editor. Spec: docs/specs/done/slice-2-scheme-edit.md, row "Edit lock".
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 21. Contract: docs/core-contract-questions.md, question 47.
// The plain texts show in part 4. The Debug texts show only with Debug on.
export const LOCK_TEXT = {
  // Another user holds the lock. The Mono editor never releases its lock, so the lock can stay after that user
  // closes the editor (Mono App/index.tsx:311-316).
  held: "Another user has this scheme open in the SchemeServe question set editor, or had it open recently. Try again later.",
  notSent: "Assist did not ask for the edit lock, because this session cannot write now. Nothing was saved.",
  timeout: "SchemeServe did not answer the request for the edit lock within 2 minutes. Nothing was saved.",
  failed: "Assist could not take the edit lock of the scheme in SchemeServe. Nothing was saved.",
  // After a take that may have landed. Assist has no lock id then, and it does not make one to release the lock.
  mayStay: "SchemeServe may have given you the edit lock. If so, the lock stays until it ends by itself.",
  forbidden:
    "You do not have permission to use the edit lock of the question set editor in SchemeServe. Nothing was saved. An administrator can give you this permission.",
  notReleased: (minutes?: number) =>
    minutes === undefined
      ? "Assist could not release the edit lock. It ends by itself after the time that SchemeServe sets."
      : `Assist could not release the edit lock. It ends by itself after ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
  debugTaken: (expiry?: string) =>
    `Edit lock: SchemeServe gave the lock${expiry === undefined ? "" : ` until ${expiry}`}. ` +
    "If you have this scheme open in the SchemeServe question set editor, SchemeServe extended that lock, and the release ends it too. " +
    "Until that editor refreshes its lock, another user can open the scheme in the editor, and you can both edit it.",
  debugNone:
    "Edit lock: SchemeServe answered 200 with no body, so no lock applied. " +
    "SchemeServe gives this answer when no lock is set up for the question set editor, or when it could not delete an expired lock.",
  debugHeld: "Edit lock: SchemeServe answered 423. Another user holds the lock. Assist does not read the body, which gives only the user id of that user.",
  debugFailed: (failure: string, status?: number) =>
    `Edit lock: the request for the lock failed (${failure}${status === undefined ? "" : `, status ${status}`}).`,
  debugNoId: "SchemeServe may have given the lock, but Assist has no lock id, so it cannot release the lock. The lock ends by itself.",
  debugReleased: "Edit lock: Assist released the lock.",
  debugNotReleased: (failure: string, status?: number) =>
    `Edit lock: the release failed (${failure}${status === undefined ? "" : `, status ${status}`}).`,
} as const;

export type LockTake = { ok: true } | { ok: false; outcome: StepOutcome };

// The lock of one Confirm run. saveStep takes it just before the read of the saved set. The runner calls release
// after the last step, on every path. release sends a call only after a take that gave a lock, and only once.
export type EditLockHolder = {
  take: () => Promise<LockTake>;
  release: () => Promise<RunNotes>;
};

// The minutes until the expiry, rounded up, or undefined when the expiry is unknown or past. Both clocks are UTC
// instants, so the time zone has no effect. A clock difference between the browser and SchemeServe does.
function minutesLeft(expiry: string | undefined, now: number): number | undefined {
  if (expiry === undefined) return undefined;
  const left = Date.parse(expiry) - now;
  return Number.isFinite(left) && left > 0 ? Math.ceil(left / 60_000) : undefined;
}

// A failure of the take after the send may have left a lock that Assist has no id for. A 4xx, 401 included, comes
// before Core writes the lock: from the sign-in check, the permission check, the model check, or the check that the
// user may see the scheme (InterfaceAccessController.cs:23, InterfaceAccessService.cs:41, :195-196).
function mayHaveLanded(failure: ApiFailureKind | "bad-reply", status: number | undefined): boolean {
  if (failure !== "bad-reply" && NOT_SENT.has(failure)) return false;
  return !(status !== undefined && status >= 400 && status < 500);
}

// The lock of one Confirm run, for one scheme. Decisions (plan Task 21):
// - Release after every take that gave a lock (Nic's decision). Core gives the same reply for a new lock and for the
//   lock of this user with a new expiry (InterfaceAccessService.cs:63-75, :152-168, DAL/InterfaceAccessData.cs:40, :67),
//   so Assist cannot tell them apart. The lock belongs to the user, not to a tab (DAL/InterfaceAccessData.cs:37). So
//   the release also deletes a lock that this user holds in a Mono editor tab. That tab refreshes only when 30 seconds
//   or less of its lock remain (Mono App/index.tsx:380-386), so up to the lock length later, at most 60 minutes
//   (Models/InterfaceAccessConfiguration.cs:17-18). If no other user opens the scheme first, the refresh makes a new
//   lock (InterfaceAccessService.cs:108-113). If another user opens it in Mono first, that user takes the lock, the
//   refresh of the first tab gets 423 (InterfaceAccessController.cs:55-58), and Mono ignores the status
//   (Mono App/index.tsx:384-391). Both users can then edit the scheme. debugTaken says so.
// - A take that may have landed with no lock id (timeout, 5xx, a body with no id) is not released. Assist does not
//   make an id. The plain text says that the lock may stay until it ends by itself.
// - A 200 with no body is "no lock applied". It can also come from an expired lock that Core could not delete
//   (InterfaceAccessService.cs:46-57). Assist cannot tell the causes apart, so it goes on in both cases.
// - A release goes out only for the id of the scheme and the user of this run (releaseEditLock).
// - No refresh. The lock length is 1 to 60 minutes (Models/InterfaceAccessConfiguration.cs:17-18), and a run can last
//   more than 4 minutes (two writes of up to 2 minutes each, and reads). But Core's save and publish do not check the
//   lock: SchemeServe.QuestionSetsApi has no reference to it. A lock that ends during the run lets the Mono editor open
//   the scheme. It cannot stop or change the run, so a refresh is not necessary.
export function createEditLock(api: ApiClient, owner: LockOwner, now: () => number = Date.now): EditLockHolder {
  const { schemeId } = owner;
  let lock: EditLock | undefined;
  const debugNotes: string[] = [];
  let released = false;

  async function take(): Promise<LockTake> {
    let result: TakeLockResult;
    try {
      result = await takeEditLock(api, schemeId);
    } catch {
      // A throw, such as a stale session, is a failure whose send is not known.
      result = { kind: "failed", failure: "network" };
    }
    if (result.kind === "taken") {
      lock = result.lock;
      debugNotes.push(LOCK_TEXT.debugTaken(result.lock.expiry));
      return { ok: true };
    }
    if (result.kind === "none") {
      debugNotes.push(LOCK_TEXT.debugNone);
      return { ok: true };
    }
    if (result.kind === "held") {
      debugNotes.push(LOCK_TEXT.debugHeld);
      return { ok: false, outcome: { state: "not run", message: LOCK_TEXT.held } };
    }
    debugNotes.push(LOCK_TEXT.debugFailed(result.failure, result.status));
    const landed = mayHaveLanded(result.failure, result.status);
    if (landed) debugNotes.push(LOCK_TEXT.debugNoId);
    // A 403 is the permission check of the take (InterfaceAccessController.cs:23, Administrators.json:946-963).
    const message =
      result.failure !== "bad-reply" && NOT_SENT.has(result.failure)
        ? LOCK_TEXT.notSent
        : result.failure === "http" && result.status === 403
          ? LOCK_TEXT.forbidden
          : result.failure === "timeout"
            ? LOCK_TEXT.timeout
            : LOCK_TEXT.failed;
    return { ok: false, outcome: { state: "not run", message: landed ? `${message} ${LOCK_TEXT.mayStay}` : message } };
  }

  // The release call starts before the first await, so it goes out at once. It never throws.
  async function release(): Promise<RunNotes> {
    const held = lock;
    if (held === undefined || released) return { notes: [], debugNotes: [...debugNotes] };
    released = true;
    let result: Awaited<ReturnType<typeof releaseEditLock>>;
    try {
      result = await releaseEditLock(api, held.accessId, owner);
    } catch {
      result = { ok: false, kind: "network" };
    }
    if (result.ok) return { notes: [], debugNotes: [...debugNotes, LOCK_TEXT.debugReleased] };
    return {
      notes: [LOCK_TEXT.notReleased(minutesLeft(held.expiry, now()))],
      debugNotes: [...debugNotes, LOCK_TEXT.debugNotReleased(result.kind, result.status)],
    };
  }

  return { take, release };
}

export type SaveStepInput = {
  api: ApiClient;
  pending: PendingSave;
  // True while the base of the proposal is still the open base. A save or a new open replaces the open base.
  isCurrentBase: (base: OpenBase) => boolean;
  // Gets the set that Core returned after a save that passed its read-back, parsed and as Core sent it.
  onSaved: (set: QuestionSet, raw: unknown) => void;
  // The edit lock of this run. The step takes it just before the read of the saved set.
  lock: EditLockHolder;
};

// Known limit: JSON.parse reads each number as a double. A C# decimal with more than about 15 significant digits
// loses precision in the read, and the save writes back the rounded value. The read-back cannot see it, because both
// sides hold the rounded value.
//
// Step 1: take the edit lock, read the scheme record again for a system id change, read the Saved set again, save the
// new set, and compare the returned set with the new set. A failure before the POST is "not run". A 400 is "failed".
// Any other failure after the POST is "outcome unknown", because the save may have landed. Nothing here sends the save
// twice.
export async function saveStep({ api, pending, isCurrentBase, onSaved, lock }: SaveStepInput): Promise<StepOutcome> {
  const { base, newSet } = pending;
  // A proposal from an older base sends no call. Its new set would undo a later save.
  if (!isCurrentBase(base)) return { state: "not run", message: SAVE_TEXT.olderBase };
  // The save sends the parsed set, so it would lose a field that Assist does not know.
  if (base.unknownFields.length > 0) return { state: "not run", message: SAVE_TEXT.unknownField };
  // The edit lock comes first. Another user's lock, or a failed take, stops the run before any other call.
  const taken = await lock.take();
  if (!taken.ok) return taken.outcome;
  // The place of Publish in a system id change comes from the Disabled flag at the open. A changed flag stops the save.
  if (pending.schemeHidden !== undefined) {
    let scheme: Awaited<ReturnType<typeof getScheme>>;
    try {
      scheme = await getScheme(api, base.schemeId);
    } catch {
      return { state: "not run", message: SAVE_TEXT.schemeRereadFailed, loadAgain: true };
    }
    if (!scheme.ok) return { state: "not run", message: SAVE_TEXT.schemeRereadFailed, loadAgain: true };
    if (schemeHidden(scheme.data) !== pending.schemeHidden) return { state: "not run", message: SAVE_TEXT.visibilityChanged, loadAgain: true };
  }
  // a. Core has no concurrency token, and the last save wins (QSA/DAL/QuestionSetsData.cs:401). So compare first.
  let again: Awaited<ReturnType<typeof getQuestionSet>>;
  try {
    again = await getQuestionSet(api, base.schemeId, "saved");
  } catch {
    return { state: "not run", message: SAVE_TEXT.rereadFailed, loadAgain: true };
  }
  if (!again.ok) return { state: "not run", message: SAVE_TEXT.rereadFailed, loadAgain: true };
  // Compare the JSON as Core sent it, so a change in a field that the parser leaves out also stops the save.
  if (!sameJson(again.data, base.raw)) return { state: "not run", message: SAVE_TEXT.changed, loadAgain: true };
  if (findUnknownFields(again.data).length > 0) return { state: "not run", message: SAVE_TEXT.unknownField };

  // b. One POST. A failure never sends it again.
  let saved: SaveResult;
  try {
    saved = await saveQuestionSet(api, base.schemeId, newSet);
  } catch {
    return { state: "outcome unknown", message: SAVE_TEXT.unknown, loadAgain: true };
  }
  if (!saved.ok) {
    if (saved.kind === "invalid") return { state: "failed", message: refusedText(saved.issues) };
    if (NOT_SENT.has(saved.kind)) return { state: "not run", message: SAVE_TEXT.notSent };
    if (saved.kind === "timeout") return { state: "outcome unknown", message: SAVE_TEXT.timeout, loadAgain: true };
    return { state: "outcome unknown", message: SAVE_TEXT.unknown, loadAgain: true };
  }

  // c. The read-back compares the set that Core returned with the new set.
  const back = compareReadBack(newSet, saved.data);
  if (!back.matches) return { state: "failed", message: SAVE_TEXT.differs, check: "differs", readBack: back.rows, loadAgain: true };

  // d. The returned set becomes the base. A set that matches the read-back parses.
  const returned = parseQuestionSet(saved.data);
  if (returned.ok) onSaved(returned.set, saved.data);
  return { state: "done", message: savedText(back.allowed), check: "matches" };
}

// The results of step 2 in plain words. Core's publish is not one transaction (QSA/DAL/QuestionSetsData.cs:467-549),
// so a publish with no clear answer may be partial.
export const PUBLISH_TEXT = {
  matches: "SchemeServe published the set. The published set matches the saved set.",
  matchesKnown: (allowed: number) =>
    `${PUBLISH_TEXT.matches} ${allowed === 1 ? "1 difference is a known change" : `${allowed} differences are known changes`} that SchemeServe makes on a publish.`,
  differs: "SchemeServe published the set, but the published set does not match the saved set. Each difference is in the table below.",
  unknown: "Assist did not get a clear answer from SchemeServe. SchemeServe may have published part of the set. Read the published set to see what it holds.",
  timeout: "SchemeServe did not answer within 2 minutes. SchemeServe may have published part of the set. Read the published set to see what it holds.",
  readFailed:
    "SchemeServe says that it published the set, but Assist could not read the published set to check it. Read the published set to see what it holds.",
  notSent: "Assist did not send the publish, because this session cannot write now. Nothing was published.",
  noSaved: "Assist has no saved set to compare with, so it did not publish.",
  recordMatches: "The risk group record has the new insurer.",
  // The saved set already has the new insurer, so a request for the same insurer gives no change.
  recordDiffers:
    "SchemeServe published the set, but the risk group record does not have the new insurer. The difference is in the table below. " +
    "To set the insurer, publish the set in SchemeServe, or make another change with Publish included. A request for the same insurer gives no change, because the saved set has it already.",
  noRecord: "SchemeServe published the set, but Assist found no risk group record with the name of the changed risk group.",
  recordNotChecked:
    "SchemeServe published the set, and the published set matches the saved set. Assist could not read the risk group records, so it could not check the insurer. Check the insurer of the risk group in SchemeServe.",
} as const;

export type PublishStepInput = {
  api: ApiClient;
  schemeId: number;
  // The set that the save of step 1 returned, parsed. The runner runs step 2 only after step 1 is "done", and a save
  // that is "done" gives this set. Undefined only when that rule breaks.
  saved: QuestionSet | undefined;
  // Gets the published set after its read-back matches, parsed and as Core sent it.
  onPublished: (set: QuestionSet, raw: unknown) => void;
  // For a risk group insurer change only: after the published set matches, read the risk group records and compare.
  insurerCheck?: InsurerCheck;
};

// The read-back row of the record check. The field is the diff path of the risk group field, so part 4 names it.
function recordRow(check: InsurerCheck, readBack: number | undefined): ReadBackRow {
  return { field: `riskGroups[${check.riskGroup}] / defaultInsurer`, intended: check.insurerId, readBack, matches: false };
}

// Read the risk group records after Publish and compare the record of the changed risk group with the saved set.
// GET /riskgroups/scheme/{id} is the route that Publish reads (QSA/DAL/QuestionSetsData.cs:471). Publish takes the first
// record with the same name, with an exact match (QSD:478), and patches its defaultInsurer (QSD:484-485, :906-909).
// So the check takes the first record with the name too. A failed read is never a pass.
async function checkRecord(api: ApiClient, schemeId: number, check: InsurerCheck): Promise<StepOutcome | undefined> {
  let records: ApiResult<RiskGroupRecord[]>;
  try {
    records = await listSchemeRiskGroups(api, schemeId);
  } catch {
    return { state: "outcome unknown", message: PUBLISH_TEXT.recordNotChecked };
  }
  if (!records.ok) return { state: "outcome unknown", message: PUBLISH_TEXT.recordNotChecked };
  const record = records.data.find((item) => item.name === check.riskGroup);
  if (record === undefined) return { state: "failed", message: PUBLISH_TEXT.noRecord, check: "differs", readBack: [recordRow(check, undefined)] };
  if (record.defaultInsurer !== check.insurerId) {
    return { state: "failed", message: PUBLISH_TEXT.recordDiffers, check: "differs", readBack: [recordRow(check, record.defaultInsurer)] };
  }
  return undefined;
}

// Step 2: publish the saved file, read the Published set, and compare it with the set that the save of step 1 returned.
// With no query, Core publishes the saved file qbuilding.xml (QuestionSetsController.cs:202-205,
// QSA/DAL/QuestionSetsData.cs:68-71, :98-121). Core writes a template row, patches, creates, and deletes risk groups, and
// writes the pages in parallel, with no transaction around them (QSA/DAL/QuestionSetsData.cs:467-549). So every failure
// after the POST is "outcome unknown": SchemeServe may have published part of the set. Nothing here sends the publish
// twice. The published read is the record. Of the publish response, only its template id is used, to check the id of
// the published read.
//
// A publish failure does not retire the base. Publish with the default file does not write the saved file
// (QSA/DAL/QuestionSetsData.cs:111-114), so the saved set is still the set that step 1 saved. A later save still reads
// the saved set again first, and stops if it changed.
export async function publishStep({ api, schemeId, saved, onPublished, insurerCheck }: PublishStepInput): Promise<StepOutcome> {
  if (saved === undefined) return { state: "not run", message: PUBLISH_TEXT.noSaved };

  // a. One POST. A failure never sends it again.
  let published: ApiResult<unknown>;
  try {
    published = await publishQuestionSet(api, schemeId);
  } catch {
    return { state: "outcome unknown", message: PUBLISH_TEXT.unknown };
  }
  if (!published.ok) {
    if (NOT_SENT.has(published.kind)) return { state: "not run", message: PUBLISH_TEXT.notSent };
    if (published.kind === "timeout") return { state: "outcome unknown", message: PUBLISH_TEXT.timeout };
    return { state: "outcome unknown", message: PUBLISH_TEXT.unknown };
  }

  // b. Read the Published set. GET /questionsets/scheme/{id}/published (QuestionSetsController.cs:39-54) gives the same
  // model as the saved read and the publish response, made by the same serializer (QSA/DAL/QuestionSetsData.cs:234-255).
  let read: ApiResult<unknown>;
  try {
    read = await getQuestionSet(api, schemeId, "published");
  } catch {
    return { state: "outcome unknown", message: PUBLISH_TEXT.readFailed };
  }
  if (!read.ok) return { state: "outcome unknown", message: PUBLISH_TEXT.readFailed };

  // c. Compare the published set with the set that the save returned.
  // The published read may have only the template id that the publish response gave (QSA/DAL/QuestionSetsData.cs:109,
  // :116). A response with no id gives no allowance, so a new id is then a mismatch row.
  const body: unknown = published.data;
  const publishedId = typeof body === "object" && body !== null ? (body as Record<string, unknown>).questionSetId : undefined;
  const back = compareReadBack(saved, read.data, { kind: "publish", publishedId });
  if (!back.matches) return { state: "failed", message: PUBLISH_TEXT.differs, check: "differs", readBack: back.rows };
  const parsed = parseQuestionSet(read.data);
  if (parsed.ok) onPublished(parsed.set, read.data);
  const matched = back.allowed === 0 ? PUBLISH_TEXT.matches : PUBLISH_TEXT.matchesKnown(back.allowed);
  if (insurerCheck === undefined) return { state: "done", message: matched, check: "matches" };

  // d. For a risk group insurer change: the published set becomes the base above, because it matches. Then the record
  // must have the new insurer, because the quote reads the record.
  const record = await checkRecord(api, schemeId, insurerCheck);
  return record ?? { state: "done", message: `${matched} ${PUBLISH_TEXT.recordMatches}`, check: "matches" };
}
