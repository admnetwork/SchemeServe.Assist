import type { ApiClient, ApiFailureKind, ApiResult } from "../client/api";
import { publishQuestionSet, saveQuestionSet, type SaveIssue, type SaveResult } from "../client/question-sets";
import { listSchemeRiskGroups } from "../client/risk-groups";
import { getQuestionSet } from "../client/schemes";
import { sameJson } from "../domain/change/diff";
import { compareReadBack } from "../domain/change/read-back";
import { findUnknownFields, parseQuestionSet } from "../domain/question-set/parse";
import type { RiskGroupRecord } from "../domain/change/insurers";
import type { ReadBackRow } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import type { OpenBase } from "./scheme-edit-proposal";
import type { StepOutcome } from "./useConfirm";

// The steps of a scheme edit. Spec: docs/specs/doing/slice-2-scheme-edit.md, "The loop", Apply.
// Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 9 (save) and Task 10 (publish). The step runner in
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
  wait: "Assist is applying another change. Wait for it to finish.",
  reload: "Load the scheme again before a new save.",
  unknownField: "SchemeServe sent a field that Assist does not know, so Assist does not save, to keep that field.",
} as const;

// The client refuses these before it sends the call, so SchemeServe did not get the save. The client never sends a
// write twice, so "no-token" can only come before the first send. See createApiClient in src/client/api.ts.
// "unauthorized-after-send" is not here: Core can answer 401 after the write landed.
const NOT_SENT: ReadonlySet<ApiFailureKind> = new Set(["signed-out", "unknown-base", "bad-path", "auth-route", "read-only", "no-token"]);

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
// the insurer id that the saved set gives it. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 15.
export type InsurerCheck = { riskGroup: string; insurerId: number };

// What step 1 needs to save: the open base that the proposal used, and the new set. In memory only.
// insurerCheck is present only for a risk group insurer change. Step 2 then reads the risk group records.
export type PendingSave = { base: OpenBase; newSet: QuestionSet; insurerCheck?: InsurerCheck };

export type SaveStepInput = {
  api: ApiClient;
  pending: PendingSave;
  // True while the base of the proposal is still the open base. A save or a new open replaces the open base.
  isCurrentBase: (base: OpenBase) => boolean;
  // Gets the set that Core returned after a save that passed its read-back, parsed and as Core sent it.
  onSaved: (set: QuestionSet, raw: unknown) => void;
};

// Known limit: JSON.parse reads each number as a double. A C# decimal with more than about 15 significant digits
// loses precision in the read, and the save writes back the rounded value. The read-back cannot see it, because both
// sides hold the rounded value.
//
// Step 1: read the Saved set again, save the new set, and compare the returned set with the new set.
// A failure before the POST is "not run". A 400 is "failed". Any other failure after the POST is "outcome unknown",
// because the save may have landed. Nothing here sends the save twice.
export async function saveStep({ api, pending, isCurrentBase, onSaved }: SaveStepInput): Promise<StepOutcome> {
  const { base, newSet } = pending;
  // A proposal from an older base sends no call. Its new set would undo a later save.
  if (!isCurrentBase(base)) return { state: "not run", message: SAVE_TEXT.olderBase };
  // The save sends the parsed set, so it would lose a field that Assist does not know.
  if (base.unknownFields.length > 0) return { state: "not run", message: SAVE_TEXT.unknownField };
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
