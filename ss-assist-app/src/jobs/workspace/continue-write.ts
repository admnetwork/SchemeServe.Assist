import { writeFinished, type StoredWritePlan } from "../../domain/change/write-plan-store";
import { WRITE_RESUME_TEXT } from "../scheme/write-resume";
import type { Loop } from "../useLoop";
import type { SchemeWork } from "./useSchemeWork";
import type { SubmissionWork } from "./useSubmissionWork";

type Options = { resume: SchemeWork["resume"]; countPublish: SubmissionWork["countPublish"]; reloadNotes: () => Promise<unknown>; say: Loop["say"] };

// Continues the write of the open scheme that did not finish. Only a button of the person calls it.
export function writeContinuer({ resume, countPublish, reloadNotes, say }: Options) {
  const { entry } = resume;
  return (leavesNotes: boolean) => {
    const isPublished = (plan: StoredWritePlan | undefined) => plan?.steps.some(({ operation, state }) => operation === "question-set.publish" && state === "done");
    void resume.continueRun(leavesNotes).then((plan) => {
      const step = plan?.steps.find(({ operation }) => operation === "question-set.publish");
      countPublish(plan?.schemeId, step?.included && !isPublished(entry?.plan) ? step.state : undefined);
      const notesStep = plan?.steps.find(({ operation }) => operation === "notes.move");
      if (notesStep) void reloadNotes();
      if (plan && writeFinished(plan)) say("assist", notesStep?.included === false ? WRITE_RESUME_TEXT.finishedNoNotes : WRITE_RESUME_TEXT.finished);
    });
  };
}
