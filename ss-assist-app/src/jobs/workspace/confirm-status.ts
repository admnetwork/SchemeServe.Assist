import { withConsequenceChecks } from "../../domain/case/status-proposal";
import { statusNotes } from "../case/status-notes";
import { statusConfirmOffReason, type OffFacts } from "../off";
import type { SessionProposal } from "../scheme/session-proposal";
import type { Confirmer } from "./page";
import type { CaseWork } from "./useCaseWork";

type Options = { shown: SessionProposal; caseWork: CaseWork; confirmer: Confirmer; offFacts: OffFacts };

// The Confirm of a change of a status, and the parts of its proposal. Only the Confirm button calls onConfirm.
export function statusConfirm({ shown, caseWork: { statusChange, consequences }, confirmer, offFacts }: Options) {
  // The counts of the consequences block replace the status warnings of part 2 only. The view validates the
  // proposal again before it shows. The steps, before, and after stay as the pick built them.
  const proposalId = shown.proposal.id;
  const consequencesView = consequences.viewFor(proposalId);
  const checkInput = statusChange.checkInput(proposalId);
  const counts = consequencesView?.kind === "ready" ? consequencesView.consequences.counts : null;
  const proposal = checkInput ? withConsequenceChecks(shown.proposal, checkInput, counts) : shown.proposal;
  // A later pick, or a new read of the case, blocks Confirm with its reason.
  const blockReason = statusChange.blockReason(proposalId);
  const detail = statusChange.details.get(proposalId);
  const changeNotes = statusNotes(proposal.action.checks ?? [], consequencesView);
  // Only the Confirm button runs the step. The step function is made when the person presses it.
  const onConfirm = () => {
    if (statusChange.blockReason(proposalId)) return;
    const runs = statusChange.stepRuns(proposalId);
    if (!runs) return;
    void confirmer.confirm(proposal, runs, () => true).then((run) => {
      if (run) statusChange.afterRun(proposalId, run);
    });
  };
  return { proposal, consequencesView, detail, changeNotes, onConfirm, waitReason: statusConfirmOffReason({ ...offFacts, outdated: blockReason }) };
}
