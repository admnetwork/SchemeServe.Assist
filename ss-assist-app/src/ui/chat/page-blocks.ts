import { SAVE_TEXT } from "../../jobs/scheme/save-step";
import type { ChatProposal } from "../../domain/chat/tool";
import type { SessionProposal } from "../../jobs/scheme/session-proposal";
import type { CaseWork } from "../../jobs/workspace/useCaseWork";
import type { Endorsements } from "../../jobs/workspace/useEndorsements";
import type { Confirmer, OpenSchemeState } from "../../jobs/workspace/page";
import type { RunState } from "../../jobs/workspace/useRunState";
import type { SchemeWork } from "../../jobs/workspace/useSchemeWork";
import type { UnsentInput } from "../../jobs/workspace/useUnsentInput";
import type { useCaseRequests } from "../../jobs/workspace/useCaseRequests";
import type { useImportJob } from "../../jobs/import/useImportJob";
import type { Ingest } from "../../jobs/submission/useIngest";
import { EDIT_TEXT } from "../useComposerSender";
import { stateAfterRun } from "./proposal-state";

// Why the chat opens nothing, changes no view, or starts no scheme edit now. Slice 19 Task 21 moves these reasons to
// src/jobs/off.ts.

// Why the chat does not open a scheme now. An open by hand has a control for each case, so the person decides there.
const CHAT_OPEN_TEXT = {
  opening: "A scheme opens now, so the chat does not open another one.",
  running: "Assist is busy with other work, so the chat does not open a scheme now. Wait until that work ends.",
  byHand: "You opened a scheme during this reply, so the chat does not open another one.",
  build: "A build is open. The chat does not open a scheme, because the build can then be lost.",
  bundle: "A bundle is loaded. The chat does not open a scheme, because the import then closes.",
  submission: "A submission is open. The chat does not open another scheme, because the submission then closes. Use Open or find.",
  form: "A quote form is open. The chat does not open another scheme, because the form then closes. Use Open or find.",
  endorsements: "An endorsement file is loaded. The chat does not open another scheme, because the file then closes. Use Open or find.",
  answerSets: "The page holds answer sets that you made. The chat does not open another scheme or case, because the sets can then go. Use Open or find.",
  openCase: "A case is open. The chat does not open another scheme or case, because the open case then closes. Use Open or find.",
  proposal: (number: number) =>
    `Proposal ${number} is not finished. The chat does not open another scheme, because the proposal then stops. To leave the proposal, select Start, or use Open or find.`,
} as const;

// Input that only a panel holds. The chat then opens nothing and changes no view (slice 13 Task 15).
const CHAT_UNSENT_TEXT = {
  submission: "The page has a text or a file for a submission that the person did not submit. The chat does not change the view, because that input is then lost. The person can submit it, or remove it. If the text does not show, the person can select \"Paste text\" again.",
  exports: "The page has choices of the person in the export panel. The chat does not change the view, because the choices are then lost. The person can leave the panel.",
  specification: "The panel \"Product specification\" reads the scheme, or has a document that the person did not download. The chat does not change the view, because that work is then lost. The person can wait for the read, download the document, or leave the panel.",
  tables: "The panel \"Export tables\" reads the scheme, or has tables that the person did not download. The chat does not change the view, because that work is then lost. The person can wait for the read, download the file, or leave the panel.",
  personal: "The panel for personal data has a document. The chat does not change the view, because the document and its list are then lost. The person can remove the document, or leave the panel.",
  synthetic: "The panel for answer sets has choices that the person did not use. The chat does not change the view, because the choices are then lost. The person can press \"Make\", or leave the panel.",
} as const;

// Why no tool of the chat changes the view now, or runs at all (slice 13 Task 15).
export const CHAT_VIEW_TEXT = {
  writing: "Assist writes to SchemeServe now. No tool of the chat runs until the write ends.",
  running: "Assist is busy with other work, so the chat does not change the view now. Wait until that work ends.",
  build: "A build is open. The chat does not change the view, because the build can then be lost.",
  bundle: "A bundle is loaded. The chat does not change the view, because the import then closes.",
  endorsements: "An endorsement file is loaded. The chat does not change the view, because the file then closes.",
  needsScheme: "The page offers this panel only with a scheme open.",
  noScheme: "The page offers this panel only with no scheme open. To close the scheme, the person selects Start.",
  readOnly: "This session cannot write, so the page does not offer this panel.",
  noCase: "No case is open.",
  quoteRuns: "The person confirmed the quote of this submission, so no new mapping starts.",
  noStatus: "This session cannot write, so Assist does not change a status.",
} as const;

// Why the chat starts no scheme edit now (slice 13 Task 16).
const CHAT_EDIT_TEXT = {
  byHand: "You opened a scheme during this reply, so the chat makes no change of it. Send your message again.",
  busy: "Another scheme change is not ready yet. Wait until its proposal is open.",
} as const;

export type BlockFacts = {
  scheme: OpenSchemeState;
  // The number of the open that the turn of the chat knows.
  chatOpened: { readonly current: number };
  run: RunState;
  confirmer: Confirmer;
  // Why no tool runs while SchemeServe checks the made-up answer sets. Undefined when no check runs.
  checkRuns: string | undefined;
  caseWork: Pick<CaseWork, "cases" | "requests" | "statusChange" | "statusOpen">;
  caseRequest: Pick<ReturnType<typeof useCaseRequests>, "busy">;
  importJob: Pick<ReturnType<typeof useImportJob>, "state" | "runner">;
  endorsements: Endorsements;
  ingest: Ingest;
  buildOpen: boolean;
  // The page holds answer sets that the person made.
  hasAnswerSets: boolean;
  unsent: { readonly current: UnsentInput };
  edit: SchemeWork["edit"];
  proposals: readonly SessionProposal[];
  // The proposal in view.
  shown: SessionProposal | undefined;
};

export function pageBlocks({ scheme, chatOpened, run, confirmer, checkRuns, caseWork, caseRequest, importJob, endorsements, ingest, buildOpen, hasAnswerSets, unsent, edit, proposals, shown }: BlockFacts) {
  const { importOff, buildHeld, facts } = run;
  const { cases, requests, statusChange, statusOpen } = caseWork;
  const subjectSchemeId = scheme.subject?.schemeId;
  const unsentText = (): string | undefined => {
    const { submission, exports, endorsements: endorsementFile, synthetic, specification, tables, personal } = unsent.current;
    return submission.has ? CHAT_UNSENT_TEXT.submission : exports.has || endorsementFile.has ? CHAT_UNSENT_TEXT.exports : synthetic.has ? CHAT_UNSENT_TEXT.synthetic : specification.has ? CHAT_UNSENT_TEXT.specification : tables.has ? CHAT_UNSENT_TEXT.tables : personal.has ? CHAT_UNSENT_TEXT.personal : undefined;
  };
  // A draft of the open base, also in a read-only session, where it has no Confirm. Or the proposal that shows, such as one
  // that Assist cannot apply. The proposal of an open and a proposal with a run are finished.
  const openDraft = () => {
    const isDraft = (item: SessionProposal) => item.proposal.id !== item.scheme?.openId && !confirmer.runs.has(item.proposal.id);
    return proposals.filter(({ proposal: { id } }) => edit.isCurrent(id)).at(-1) ?? (shown && isDraft(shown) ? shown : undefined);
  };
  // The draft that a new request of the chat replaces. A proposal with a finished run is not open, also when its save failed. A
  // scheme edit does not replace a status proposal.
  const chatDraft = (): number | undefined => {
    const open = openDraft();
    return open && !statusChange.isStatusProposal(open.proposal.id) && confirmer.runs.get(open.proposal.id)?.kind !== "finished" ? open.number : undefined;
  };
  // What became of each proposal of the chat.
  const chatProposals = (): ChatProposal[] => {
    const open = [chatDraft(), statusOpen()];
    const stateOf = ({ number, proposal: { id, change } }: SessionProposal): ChatProposal["state"] => {
      const ran = confirmer.runs.get(id);
      if (ran?.kind !== "finished") return open.includes(number) || ran ? "open" : "closed";
      return stateAfterRun(change.steps, ran.run.result.steps);
    };
    return proposals.filter(({ fromChat }) => fromChat !== undefined).map((item) => ({ number: item.number, state: stateOf(item) }));
  };
  const openBlock = (): string | undefined => {
    if (scheme.openingChoice()) return CHAT_OPEN_TEXT.opening;
    if (importOff || buildHeld || requests.busy || caseRequest.busy || facts.resuming || facts.submissionRuns || facts.exportReads) return CHAT_OPEN_TEXT.running;
    if (scheme.openCount() !== chatOpened.current) return CHAT_OPEN_TEXT.byHand;
    if (buildOpen) return CHAT_OPEN_TEXT.build;
    if (importJob.state.status !== "empty") return CHAT_OPEN_TEXT.bundle;
    const held = unsentText();
    if (held) return held;
    if (hasAnswerSets) return CHAT_OPEN_TEXT.answerSets;
    if (cases.openCase) return CHAT_OPEN_TEXT.openCase;
    if (ingest.state.kind !== "empty") return ingest.state.submission === null ? CHAT_OPEN_TEXT.form : CHAT_OPEN_TEXT.submission;
    if (subjectSchemeId !== undefined && endorsements.loader.stateFor(subjectSchemeId).status !== "idle") return CHAT_OPEN_TEXT.endorsements;
    const waits = openDraft();
    return waits && CHAT_OPEN_TEXT.proposal(waits.number);
  };
  // Slice 13 Task 15. A write stops each tool. Other work stops a tool that changes the view, and so does a panel that loses its
  // content when it closes. A proposal, the open case, and a submission stay in memory.
  const writing = checkRuns ?? (confirmer.running || importJob.runner.running || endorsements.writer.running || facts.resuming ? CHAT_VIEW_TEXT.writing : undefined);
  const viewBlock = (): string | undefined => {
    if (writing) return writing;
    if (scheme.openingChoice() || cases.stateNow().kind === "reading" || importOff || buildHeld || requests.busy || caseRequest.busy) return CHAT_VIEW_TEXT.running;
    if (buildOpen) return CHAT_VIEW_TEXT.build;
    if (importJob.state.status !== "empty") return CHAT_VIEW_TEXT.bundle;
    if (subjectSchemeId !== undefined && endorsements.loader.stateFor(subjectSchemeId).status !== "idle") return CHAT_VIEW_TEXT.endorsements;
    return unsentText();
  };
  // Why no scheme edit can start now. The words of the person belong to the scheme that was open when the person sent them.
  const editBlock = (): string | undefined => {
    if (scheme.openCount() !== chatOpened.current) return CHAT_EDIT_TEXT.byHand;
    if (!scheme.editBase) return EDIT_TEXT.setUnreadable;
    if (scheme.isRetired(scheme.editBase)) return SAVE_TEXT.reload;
    return edit.busy ? CHAT_EDIT_TEXT.busy : undefined;
  };
  return { chatDraft, chatProposals, openBlock, writing, viewBlock, editBlock };
}
