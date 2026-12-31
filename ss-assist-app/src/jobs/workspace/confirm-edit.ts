import { editConfirmOffReason, type OffFacts } from "../off";
import type { SessionProposal } from "../scheme/session-proposal";
import { isStepIncluded } from "../scheme/scheme-edit-proposal";
import type { Loop } from "../useLoop";
import type { Confirmer } from "./page";
import type { SchemeWork } from "./useSchemeWork";
import type { SubmissionWork } from "./useSubmissionWork";

// The notes of the open scheme, as the page shows them.
type NotesNow = {
  view: Readonly<{ schemeId: number; load: { kind: "loading" } | { kind: "failed" } | { kind: "ready"; noRows: boolean } }> | null;
  reload: () => Promise<unknown>;
};

type Options = {
  shown: SessionProposal;
  loop: Loop;
  edit: SchemeWork["edit"];
  confirmer: Confirmer;
  countPublish: SubmissionWork["countPublish"];
  notes: NotesNow;
  // The write of the notes of the open scheme did not finish.
  notesHeld: boolean;
  offFacts: OffFacts;
};

// The Confirm of a scheme edit, and what a finished write reads again. Only the Confirm button calls onConfirm.
export function editConfirm({ shown, loop, edit, confirmer, countPublish, notes, notesHeld, offFacts }: Options) {
  const { proposal } = shown;
  const proposalId = proposal.id;
  // The include choices live in useLoop, so they stay when the person selects another proposal and comes back.
  const leftOut = loop.leftOut.get(proposalId);
  const movesNotes = proposal.change.steps.some((step) => step.operation === "notes.move");
  // Only the Confirm button runs the steps. The step functions are made when the person selects it.
  const onConfirm = edit.canConfirm(proposalId)
    ? () => {
        const included = (n: number) => {
          const step = proposal.change.steps.find((item) => item.n === n);
          return step === undefined || isStepIncluded(step, leftOut, shown.plain);
        };
        const runs = edit.stepRuns(proposalId, included);
        if (!runs) return;
        // After the run, the next change of the request shows, or the conversation says why it does not.
        // A publish step that the change requires runs whatever the include control holds.
        void confirmer.confirm(proposal, runs.steps, (step) => isStepIncluded(step, leftOut, shown.plain), runs.cleanup).then((run) => {
          if (!run) return;
          const publishN = proposal.change.steps.find((step) => step.operation === "question-set.publish")?.n;
          countPublish(shown.scheme?.schemeId, run.result.steps.find((step) => step.n === publishN)?.state);
          void edit.afterRun(proposalId, run);
          if (movesNotes) void notes.reload();
        });
      }
    : undefined;
  const noteDecision = edit.noteDecision(proposalId);
  const waitReason = editConfirmOffReason({
    ...offFacts,
    canApply: onConfirm !== undefined,
    retired: edit.isRetired(proposalId),
    current: edit.isCurrent(proposalId),
    writeWaits: edit.isBlockedByWrite(proposalId),
    notesUndecided: noteDecision !== undefined && !noteDecision.isDecided,
    movesNotes,
  });
  // After the save passed its read-back, the person can write the reason (slice 13 Task 29). The run saves the set in step 1.
  const ran = confirmer.runs.get(proposalId);
  // While the move of the notes waits, the note is still on the old system id, and a new note would stop the move.
  const isSaved = !notesHeld && ran?.kind === "finished" && ran.run.result.steps.find(({ n }) => n === 1)?.state === "done";
  const { view } = notes;
  const changed = isSaved && view?.load.kind === "ready" && !view.load.noRows && view.schemeId === shown.scheme?.schemeId ? edit.changedItem(proposalId) : undefined;
  return { leftOut, onConfirm, noteDecision, waitReason, progress: ran, changed };
}
