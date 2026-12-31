import type { ApiClient } from "../../client/api";
import { getQuestionSet } from "../../client/schemes";
import { compareReadBack } from "../../domain/change/read-back";
import { continueKind, parsedSetHash, rawSetHash, withStepResult, type StoredStep, type StoredStepState, type StoredWritePlan } from "../../domain/change/write-plan-store";
import type { RecordWrite, WriteOperation } from "../../domain/change/write-steps";
import type { StepState } from "../../domain/proposal";
import { findUnknownFields, parseQuestionSet } from "../../domain/question-set/parse";
import type { QuestionSet } from "../../domain/question-set/types";
import { moveNotes } from "../notes/move-notes";
import type { NotesFile } from "../notes/save-note";
import { ratingStep } from "./rating-step";
import { ruleStep } from "./rule-step";
import { createEditLock, publishStep } from "./save-step";
import { textStep } from "./text-step";
import { RUNNER_TEXT, type StepOutcome } from "../useConfirm";

// The continue of a write that stopped, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. Spec: docs/specs/doing/slice-15-system-id-change.md, "The write".
// The continue uses the stored plan only. The set that the save wrote is not in storage, so a continue is possible only
// after step 1 is done. It runs each included step that is not done, in order, and a failure stops the write, as in the
// first run. Each step reads its records before it writes and skips a record that has the new names already, so a
// continue never writes a record twice.
//
// A set save with no clear result (step 1 "running" or "outcome unknown"): Assist reads the saved set, refuses a set with
// a field that it does not know, and compares the parsed set with the hash of the set that the person confirmed. The
// same set means that the save landed: step 1 becomes "done", and the continue goes on. Another set means that Assist
// cannot tell. The plan stays, and the person checks the scheme. The raw hash is not possible here, because the plan
// gets the raw hash from the save response, and this save gave none.
//
// Publish with no set in memory (step 2, or the last step on a hidden scheme): Assist takes the edit lock of the
// question set editor, as step 1 does. Then it reads the saved set, refuses a set with a field that it does not know,
// and compares the hash of the raw set with the hash of the raw set that step 1 saved. A different set stops the step,
// and Assist publishes nothing. Then Assist reads the published set. When it matches the saved set, an earlier Publish
// landed, and Assist does not publish again.
// Else Assist publishes the saved file, as the Publish of slice 2 does, and compares the published set with the saved set
// that it read. Assist releases the lock after the publish and its read-back.

export const WRITE_RESUME_TEXT = {
  heading: "A write of this scheme did not finish",
  lead: "Assist keeps the steps of the write in browser storage. Each line shows what Assist wrote and what it did not write.",
  beforeSave: "The write stopped before the set save finished. Assist does not keep the question set, so it cannot continue this write. Send the request again.",
  notStored: "Browser storage refused the steps of this write. Assist cannot continue this write after a reload.",
  continue: "Continue the write",
  dismiss: "Dismiss",
  dismissNote: "Dismiss makes Assist forget this write. It does not undo a step that Assist wrote.",
  continuing: "Assist is continuing the write.",
  leftOut: "you left out this step.",
  leaveNotes: "Leave the notes as they are and continue",
  leaveNotesNote: 'With "Leave the notes as they are and continue", Assist does not move the notes. It removes no note.',
  leftNotes: "you left the notes as they are. The notes did not move to the new system ids.",
  finishedNoNotes: "Assist finished the write. The notes did not move to the new system ids, because you left them as they are. Each other step is done.",
  finished: "Assist finished the write. Each step is done.",
  blocked: "A write of this scheme did not finish. Continue it or dismiss it before a new write.",
  savedChanged: "The saved set changed after step 1, so Assist did not publish it. Check the saved set in SchemeServe.",
  unknownField: "The saved set has a field that Assist does not know, so Assist did not publish it.",
  saveCheck: "SchemeServe may have saved the set. Continue reads the saved set first and compares it with the set of your proposal.",
  saveUnclear:
    "Assist cannot tell if SchemeServe saved the set. Check the saved set of the scheme in SchemeServe. Then dismiss this write and send the request again.",
  saveCheckFailed: "Assist could not read the saved set, so it could not check the save. Try again later.",
  changesHeading: "What Continue writes",
  rename: (from: string, to: string) => `System id ${from} to ${to}`,
  publishLine: "Publish the saved set.",
  savedReadFailed: "Assist could not read the saved set, so it did not publish it.",
  publishedAlready: "The published set matches the saved set already, so Assist did not publish it again.",
  operation: {
    "question-set.save": "save the question set",
    "question-set.publish": "Publish",
    "rules.update": "rules",
    "ratings.replace": "ratings",
    "endorsements.update": "endorsements",
    "email-templates.update": "email templates",
    "notes.move": "notes",
  } satisfies Record<WriteOperation, string>,
  state: {
    pending: "not run.",
    running: "stopped while it ran. SchemeServe may have written part of this step.",
    done: "done.",
    failed: "failed.",
    held: "held.",
    "not run": "not run.",
    "outcome unknown": "outcome unknown. SchemeServe may have written part of this step.",
  } satisfies Record<StoredStepState, string>,
  write: {
    written: "Assist wrote it.",
    "new names": "it had the new system ids, so Assist did not write it.",
    "not written": "Assist did not write it.",
    unknown: "SchemeServe may have written it.",
    differs: "Assist wrote it, but it does not read back as planned.",
  } satisfies Record<RecordWrite, string>,
} as const;

export type ContinueResult = { plan: StoredWritePlan; messages: ReadonlyMap<number, string> };

// Gets the published set after a Publish continue, parsed and as Core sent it, so the workspace can make it the base.
export type OnPublished = (set: QuestionSet, raw: unknown) => void;

type SavedRead = { kind: "read"; raw: unknown; set: QuestionSet } | { kind: "unknown-field" } | { kind: "failed" };

// The saved set as Core sent it, and parsed. A set with a field that Assist does not know is refused, as the set save
// does (save-step.ts).
async function readSaved(api: ApiClient, schemeId: number): Promise<SavedRead> {
  let read: Awaited<ReturnType<typeof getQuestionSet>>;
  try {
    read = await getQuestionSet(api, schemeId, "saved");
  } catch {
    return { kind: "failed" };
  }
  if (!read.ok) return { kind: "failed" };
  if (findUnknownFields(read.data).length > 0) return { kind: "unknown-field" };
  const parsed = parseQuestionSet(read.data);
  return parsed.ok ? { kind: "read", raw: read.data, set: parsed.set } : { kind: "failed" };
}

// The saved set, when it is still the set that step 1 saved: the hash of the raw saved set equals savedHash. Else the
// outcome of a Publish that does not run, so that Assist publishes nothing. The continue of Publish uses it, and so does
// the Publish of a hidden scheme after the other steps (slice 15 Task 13). The caller holds the edit lock.
export type SavedCheck = { ok: true; raw: unknown; set: QuestionSet } | { ok: false; outcome: StepOutcome };

export async function checkSavedUnchanged(api: ApiClient, schemeId: number, savedHash: string | undefined): Promise<SavedCheck> {
  const saved = await readSaved(api, schemeId);
  if (saved.kind === "failed") return { ok: false, outcome: { state: "not run", message: WRITE_RESUME_TEXT.savedReadFailed } };
  if (saved.kind === "unknown-field") return { ok: false, outcome: { state: "not run", message: WRITE_RESUME_TEXT.unknownField } };
  if (savedHash === undefined || rawSetHash(saved.raw) !== savedHash) return { ok: false, outcome: { state: "not run", message: WRITE_RESUME_TEXT.savedChanged } };
  return { ok: true, raw: saved.raw, set: saved.set };
}

// The continue of Publish. It gives "done" with no write when an earlier Publish landed. It holds the edit lock from
// before the read of the saved set until after the publish and its read-back.
async function publishAgain(api: ApiClient, plan: StoredWritePlan, onPublished: OnPublished): Promise<StepOutcome> {
  const lock = createEditLock(api, { schemeId: plan.schemeId, userId: plan.userId });
  const taken = await lock.take();
  if (!taken.ok) return taken.outcome;
  try {
    const saved = await checkSavedUnchanged(api, plan.schemeId, plan.savedHash);
    if (!saved.ok) return saved.outcome;
    try {
      const published = await getQuestionSet(api, plan.schemeId, "published");
      if (published.ok) {
        const body: unknown = published.data;
        const publishedId = typeof body === "object" && body !== null ? (body as Record<string, unknown>).questionSetId : undefined;
        if (compareReadBack(saved.set, published.data, { kind: "publish", publishedId }).matches) return { state: "done", message: WRITE_RESUME_TEXT.publishedAlready, check: "matches" };
      }
    } catch {
      // A failed read of the published set gives no skip. Publish runs, and its read-back checks the result.
    }
    return await publishStep({ api, schemeId: plan.schemeId, saved: saved.set, onPublished });
  } finally {
    await lock.release();
  }
}

// The check of a set save with no clear result. It gives the plan with step 1 "done" when the save landed.
async function checkSave(api: ApiClient, plan: StoredWritePlan): Promise<{ plan: StoredWritePlan; message?: string }> {
  const saved = await readSaved(api, plan.schemeId);
  if (saved.kind === "failed") return { plan, message: WRITE_RESUME_TEXT.saveCheckFailed };
  if (saved.kind === "read" && parsedSetHash(saved.set) === plan.intendedHash) {
    return { plan: withStepResult({ ...plan, savedHash: rawSetHash(saved.raw) }, 1, "done") };
  }
  return { plan: { ...plan, saveUnclear: true }, message: WRITE_RESUME_TEXT.saveUnclear };
}

function runStep(api: ApiClient, plan: StoredWritePlan, step: StoredStep, onPublished: OnPublished, isUnclear: boolean, onNotesFile?: (file: NotesFile) => void): Promise<StepOutcome> {
  switch (step.operation) {
    case "question-set.publish":
      return publishAgain(api, plan, onPublished);
    case "rules.update":
      return ruleStep({ api, environment: plan.environment, step });
    case "ratings.replace":
      return ratingStep({ api, step });
    case "endorsements.update":
    case "email-templates.update":
      return textStep({ api, step });
    case "notes.move":
      return moveNotes({ api, schemeId: plan.schemeId, isUnclear, records: step.records.flatMap((record) => (record.kind === "note" ? [record] : [])), onFile: onNotesFile });
    default:
      // The set save never runs again: its set is not in storage. continueKind stops a continue before it.
      return Promise.resolve({ state: "not run" });
  }
}

// Continue the write from the first step that is not done. onChange gets the plan before and after each step, so the
// caller can store it. A write that cannot continue gives the plan back, and sends nothing.
export async function continueWrite({
  api,
  plan,
  onChange,
  onPublished = () => {},
  onNotesFile,
}: {
  api: ApiClient;
  plan: StoredWritePlan;
  onChange: (plan: StoredWritePlan) => void;
  onPublished?: OnPublished;
  // Gets the file with all the notes when the notes step cannot prove its write.
  onNotesFile?: (file: NotesFile) => void;
}): Promise<ContinueResult> {
  const messages = new Map<number, string>();
  const kind = continueKind(plan);
  if (kind !== "continue" && kind !== "check-save") return { plan, messages };
  let current = plan;
  if (kind === "check-save") {
    const checked = await checkSave(api, plan);
    if (checked.message !== undefined) messages.set(1, checked.message);
    if (checked.plan !== plan) onChange(checked.plan);
    if (continueKind(checked.plan) !== "continue") return { plan: checked.plan, messages };
    current = checked.plan;
  }
  for (const step of current.steps) {
    if (!step.included || step.state === "done") continue;
    const isUnclear = step.state === "running" || step.state === "outcome unknown";
    current = withStepResult(current, step.n, "running");
    onChange(current);
    let outcome: StepOutcome;
    try {
      outcome = await runStep(api, current, step, onPublished, isUnclear, onNotesFile);
    } catch {
      outcome = { state: "outcome unknown", message: RUNNER_TEXT.unexpected };
    }
    const state: StepState = outcome.state;
    current = withStepResult(current, step.n, state, outcome.records);
    if (outcome.message !== undefined) messages.set(step.n, outcome.message);
    onChange(current);
    // A failure stops the write. The later steps keep their state.
    if (state !== "done") break;
  }
  return { plan: current, messages };
}
