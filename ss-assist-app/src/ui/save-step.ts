import type { ApiClient, ApiFailureKind } from "../client/api";
import { saveQuestionSet, type SaveIssue, type SaveResult } from "../client/question-sets";
import { getQuestionSet } from "../client/schemes";
import { sameJson } from "../domain/change/diff";
import { compareReadBack } from "../domain/change/read-back";
import { findUnknownFields, parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import type { OpenBase } from "./scheme-edit-proposal";
import type { StepOutcome } from "./useConfirm";

// The steps of a scheme edit. Spec: docs/specs/doing/slice-2-scheme-edit.md, "The loop", Apply.
// Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 9. The step runner in useConfirm calls them after Confirm.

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
  publishNext: "Publish comes in the next task",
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

// What step 1 needs to save: the open base that the proposal used, and the new set. In memory only.
export type PendingSave = { base: OpenBase; newSet: QuestionSet };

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

// Step 2 runs in Task 10. It sends no call.
export async function publishStep(): Promise<StepOutcome> {
  return { state: "not run", message: SAVE_TEXT.publishNext };
}
