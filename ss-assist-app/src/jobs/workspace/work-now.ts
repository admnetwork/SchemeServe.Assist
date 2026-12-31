import { runWork } from "../build/endorsement-load";
import type { BuildActivity } from "../build/build-activity";
import type { ImportWork, InProgress } from "../leave";
import type { SessionProposal } from "../scheme/session-proposal";
import type { Ingest } from "../submission/useIngest";
import { isQuoteWritten, type QuoteWrite } from "../submission/useQuoteWrite";
import type { Confirmer } from "./page";
import type { Endorsements } from "./useEndorsements";
import type { Unsent, UnsentInput } from "./useUnsentInput";

// What the person did not finish, at this moment (slice 19 Task 24). src/jobs/leave.ts says which of it a click drops.

// The note editor, while it is open. "ask": it has a text that is not saved. "busy": its save runs.
type NoteHold = { state: () => "free" | "ask" | "busy"; hasText: () => boolean; hasFile: () => boolean };

export type WorkFacts = {
  unsent: UnsentInput;
  build: { buildOpen: boolean; activity: BuildActivity; isBuildKept: (bundleId: string | undefined) => boolean };
  importWork: ImportWork | undefined;
  areChoicesKept: () => boolean;
  readOnly: boolean;
  proposals: readonly SessionProposal[];
  isCurrent: (proposalId: string) => boolean;
  runs: Confirmer["runs"];
  // The count of the made-up answer sets of the page.
  answerSets: number;
  ingest: Ingest;
  quoteWrite: QuoteWrite;
  endorsements: Endorsements;
  openSchemeId: number | undefined;
  noteEditor: NoteHold | null;
  // A table of notes that the person did not download.
  canLoseNotes: boolean;
  draft: string;
  // Words in "Give feedback" or "Report a problem".
  hasOwnWords: boolean;
  writes: boolean;
};

const isOpen = ({ has, count }: Unsent) => has && count !== 0;

export function workInProgress(facts: WorkFacts): InProgress {
  const { ingest, noteEditor } = facts;
  const { submission, exports, endorsements, endorsementLoad, synthetic, specification, tables, personal } = facts.unsent;
  const { buildOpen, activity, isBuildKept } = facts.build;
  const built = (part: { bundleId?: string } | undefined) => buildOpen && part !== undefined && !isBuildKept(part.bundleId);
  const { results, changes, rules, ratings, documents } = activity;
  // A proposal that Confirm can still run. A new open of the scheme ends that.
  const waits = facts.readOnly ? undefined : facts.proposals.filter(({ proposal: { id } }) => facts.isCurrent(id) && !facts.runs.has(id)).at(-1);
  const noteState = noteEditor?.state();
  const isCleaning = ingest.state.kind === "cleaning";
  return {
    import: facts.importWork && { ...facts.importWork, kept: facts.areChoicesKept() },
    build: { sections: built(results) ? (results?.sections ?? 0) : 0, changes: built(changes) ? (changes?.count ?? 0) : 0, plan: buildOpen && activity.plan, running: buildOpen && activity.running, reading: buildOpen && activity.reading },
    rules: built(rules) ? rules : undefined,
    ratingEdits: built(ratings) ? ratings?.count : undefined,
    documents: built(documents) ? documents?.count : undefined,
    endorsementExport: isOpen(endorsements),
    endorsementLoad: endorsementLoad.has ? (endorsementLoad.count ?? 1) : 0,
    endorsementRun: endorsementRun(facts),
    answerForm: isOpen(synthetic),
    answerSets: facts.answerSets,
    submissionInput: !isCleaning && isOpen(submission),
    cleanCopy: isCleaning && isOpen(submission),
    submission: ingest.state.kind === "empty" || isQuoteWritten(facts.quoteWrite) ? undefined : { form: ingest.state.submission === null, answers: ingest.ownAnswers, isEdited: ingest.isEdited },
    personal: isOpen(personal),
    ratingFileEdits: exports.has ? (exports.count ?? 0) : 0,
    specification: isOpen(specification),
    tables: isOpen(tables),
    proposal: waits?.number,
    note: noteState === "busy" ? "saving" : noteState === "ask" && noteEditor?.hasText() ? "text" : undefined,
    notesFile: facts.canLoseNotes || noteEditor?.hasFile() === true,
    message: facts.draft.trim() !== "",
    report: facts.hasOwnWords,
    write: facts.writes,
  };
}

// The result of an endorsement load goes when its panel closes, because the file goes.
function endorsementRun({ endorsements: { loader, writer }, openSchemeId }: WorkFacts): InProgress["endorsementRun"] {
  const load = openSchemeId === undefined ? undefined : loader.stateFor(openSchemeId);
  return openSchemeId !== undefined && load?.status === "ready" ? runWork(writer.stateFor(openSchemeId, load.loadId)) : undefined;
}
