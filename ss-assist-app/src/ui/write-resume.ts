import type { ApiClient } from "../client/api";
import { getQuestionSet } from "../client/schemes";
import { compareReadBack } from "../domain/change/read-back";
import { continueKind, questionSetHash, withStepResult, type StoredStep, type StoredStepState, type StoredWritePlan } from "../domain/change/write-plan-store";
import type { RecordWrite, WriteOperation } from "../domain/change/write-steps";
import type { StepState } from "../domain/proposal";
import { parseQuestionSet } from "../domain/question-set/parse";
import { ratingStep } from "./rating-step";
import { ruleStep } from "./rule-step";
import { publishStep } from "./save-step";
import { textStep } from "./text-step";
import { RUNNER_TEXT, type StepOutcome } from "./useConfirm";

// The continue of a write that stopped, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. Spec: docs/specs/doing/slice-15-system-id-change.md, "The write".
// The continue uses the stored plan only. The set that the save wrote is not in storage, so a continue is possible only
// after step 1 is done. It runs each included step that is not done, in order, and a failure stops the write, as in the
// first run. Each step reads its records before it writes and skips a record that has the new names already, so a
// continue never writes a record twice.
//
// Publish (step 2) with no set in memory: Assist reads the saved set and compares its hash with the hash of the set that
// step 1 saved. A different set stops the step, and Assist publishes nothing. Then Assist reads the published set. When
// it matches the saved set, an earlier Publish landed, and Assist does not publish again. Else Assist publishes the saved
// file, as the Publish of slice 2 does, and compares the published set with the saved set that it read.

export const WRITE_RESUME_TEXT = {
  heading: "A write of this scheme did not finish",
  lead: "Assist keeps the steps of the write in browser storage. Each line shows what Assist wrote and what it did not write.",
  beforeSave: "The write stopped before the set save finished. Assist does not keep the question set, so it cannot continue this write. Send the request again.",
  saveUnknown: "SchemeServe may have saved the set. Load the scheme again to see the saved set before you send the request again.",
  notStored: "Browser storage refused the steps of this write. Assist cannot continue this write after a reload.",
  continue: "Continue the write",
  dismiss: "Dismiss",
  dismissNote: "Dismiss makes Assist forget this write. It does not undo a step that Assist wrote.",
  continuing: "Assist is continuing the write.",
  leftOut: "you left out this step.",
  finished: "Assist finished the write. Each step is done.",
  blocked: "A write of this scheme did not finish. Continue it or dismiss it before a new write.",
  savedChanged: "The saved set changed after step 1, so Assist did not publish it. Check the saved set in SchemeServe.",
  savedReadFailed: "Assist could not read the saved set, so it did not publish it.",
  publishedAlready: "The published set matches the saved set already, so Assist did not publish it again.",
  operation: {
    "question-set.save": "save the question set",
    "question-set.publish": "Publish",
    "rules.update": "rules",
    "ratings.replace": "ratings",
    "endorsements.update": "endorsements",
    "email-templates.update": "email templates",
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

// The continue of Publish. It gives "done" with no write when an earlier Publish landed.
async function publishAgain(api: ApiClient, plan: StoredWritePlan): Promise<StepOutcome> {
  let read: Awaited<ReturnType<typeof getQuestionSet>>;
  try {
    read = await getQuestionSet(api, plan.schemeId, "saved");
  } catch {
    return { state: "not run", message: WRITE_RESUME_TEXT.savedReadFailed };
  }
  const parsed = read.ok ? parseQuestionSet(read.data) : undefined;
  if (!parsed?.ok) return { state: "not run", message: WRITE_RESUME_TEXT.savedReadFailed };
  if (plan.savedHash === undefined || questionSetHash(parsed.set) !== plan.savedHash) return { state: "not run", message: WRITE_RESUME_TEXT.savedChanged };
  try {
    const published = await getQuestionSet(api, plan.schemeId, "published");
    if (published.ok) {
      const body: unknown = published.data;
      const publishedId = typeof body === "object" && body !== null ? (body as Record<string, unknown>).questionSetId : undefined;
      if (compareReadBack(parsed.set, published.data, { kind: "publish", publishedId }).matches) return { state: "done", message: WRITE_RESUME_TEXT.publishedAlready, check: "matches" };
    }
  } catch {
    // A failed read of the published set gives no skip. Publish runs, and its read-back checks the result.
  }
  return publishStep({ api, schemeId: plan.schemeId, saved: parsed.set, onPublished: () => {} });
}

function runStep(api: ApiClient, plan: StoredWritePlan, step: StoredStep): Promise<StepOutcome> {
  switch (step.operation) {
    case "question-set.publish":
      return publishAgain(api, plan);
    case "rules.update":
      return ruleStep({ api, step });
    case "ratings.replace":
      return ratingStep({ api, step });
    case "endorsements.update":
    case "email-templates.update":
      return textStep({ api, step });
    default:
      // The set save never runs again: its set is not in storage. continueKind stops a continue before it.
      return Promise.resolve({ state: "not run" });
  }
}

// Continue the write from the first step that is not done. onChange gets the plan before and after each step, so the
// caller can store it. A write that cannot continue gives the plan back, and sends nothing.
export async function continueWrite({ api, plan, onChange }: { api: ApiClient; plan: StoredWritePlan; onChange: (plan: StoredWritePlan) => void }): Promise<ContinueResult> {
  const messages = new Map<number, string>();
  if (continueKind(plan) !== "continue") return { plan, messages };
  let current = plan;
  for (const step of plan.steps) {
    if (!step.included || step.state === "done") continue;
    current = withStepResult(current, step.n, "running", step.results);
    onChange(current);
    let outcome: StepOutcome;
    try {
      outcome = await runStep(api, current, step);
    } catch {
      outcome = { state: "outcome unknown", message: RUNNER_TEXT.unexpected };
    }
    const state: StepState = outcome.state;
    current = withStepResult(current, step.n, state, outcome.records ?? step.results);
    if (outcome.message !== undefined) messages.set(step.n, outcome.message);
    onChange(current);
    // A failure stops the write. The later steps keep their state.
    if (state !== "done") break;
  }
  return { plan: current, messages };
}
