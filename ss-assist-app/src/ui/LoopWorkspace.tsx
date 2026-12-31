import { DEFAULT_VERSION } from "../domain/scheme-version";
import { OpenSavedContext, type OpenSaved } from "./open-saved";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { markCurrentSaved } from "../jobs/scheme/planned-changes";
import type { ApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import { isAdmSuperUser } from "../client/claims";
import type { QuestionSetVersion } from "../client/schemes";
import type { Session } from "../client/session";
import { sessionLog } from "../client/session-log";
import type { Issue, Proposal, Source } from "../domain/proposal";
import {
  bulkCheckOffReason,
  editConfirmOffReason,
  getQuoteOffReason,
  isBuildHeld,
  isCompareOff,
  isEndorsementExportOff,
  isEndorsementLoadOff,
  isFindOff,
  isImportOff,
  isResumeOff,
  isRulesOff,
  isScoreTestOff,
  isShowCaseOff,
  isStartOff,
  isSubmissionOff,
  isUsageOff,
  specificationOff,
  statusConfirmOffReason,
  statusOffReason,
  versionOffReason,
  type OffFacts,
} from "../jobs/off";
import type { FindKind, FindPurpose } from "../jobs/find/kinds";
import type { SchemeChoice } from "../jobs/find/scheme-choice";
import type { FoundCase } from "../jobs/find/search";
import { useFind } from "../jobs/find/useFind";
import { FIND_WORDS } from "../jobs/find/words";
import { CaseColumn, CaseContext } from "./case/CaseContext";
import { caseLoad } from "../jobs/case/case-view";
import { statusNotes } from "../jobs/case/status-notes";
import { StatusNotes } from "./case/StatusNotes";
import { caseSchemeSet, useCaseQuestions } from "../jobs/case/useCaseQuestions";
import { FindCase, FindContext } from "./case/FindCase";
import { findContextCounts, type FindTab } from "../jobs/case/find-view";
import { clientSearchContext, useClientSearch } from "../jobs/case/useClientSearch";
import { caseListContext, listFilters, useCaseList } from "../jobs/case/useCaseList";
import { openCaseReply, useOpenCase, type OpenCaseResult, type OpenOptions, type OtherScheme } from "../jobs/case/useOpenCase";
import { StatusPicker } from "./case/StatusPicker";
import { StatusResult } from "./case/StatusResult";
import { confirmTail, STATUS_TEXT } from "../jobs/case/status-step";
import { accessRecordOf, STATUS_CHANGE_TEXT, statusRefusal, useStatusChange } from "../jobs/case/useStatusChange";
import { useCaseRequest } from "../jobs/case/useCaseRequest";
import { CASE_REQUEST_TEXT, proposeReply } from "../jobs/case/case-request-text";
import type { OpenCase } from "../jobs/case/useOpenCase";
import type { TargetStatus } from "../domain/case/statuses";
import type { Method } from "../domain/proposal";
import type { JobOutcome } from "../domain/usage/event";
import { useConsequences } from "../jobs/case/useConsequences";
import { ConsequencesBlock } from "./case/Consequences";
import { withConsequenceChecks } from "../domain/case/status-proposal";
import { EnvTag } from "./EnvTag";
import { FindDialog } from "./find/FindDialog";
import { FindLayer } from "./find/FindLayer";
import { ExportPanel } from "./bundle/ExportPanel";
import { EndorsementExport } from "./build/EndorsementExport";
import { useExport } from "../jobs/export/useExport";
import { EXPORT_RESULT_TEXT } from "../jobs/export/words";
import { dropQuestion, leaveQuestion, type Exit, type ImportWork, type InProgress } from "../jobs/leave";
import { useLeave } from "../jobs/useLeave";
import { useImportJob } from "../jobs/import/useImportJob";
import { IMPORT_RESULT_TEXT, importSource } from "../jobs/import/words";
import { ImportPanel } from "./bundle/ImportPanel";
import { mappingKey } from "../domain/bundle/mapping";
import { endorsementLoadEntry, runWork } from "../jobs/build/endorsement-load";
import { EndorsementLoad } from "./build/EndorsementLoad";
import { useEndorsementLoad } from "../jobs/build/useEndorsementLoad";
import { useEndorsementWrite } from "../jobs/build/useEndorsementWrite";
import { CLEAN_TEXT } from "../jobs/submission/clean-rule";
import { CleanSubmission } from "./privacy/CleanSubmission";
import { IngestColumn } from "./ingest/IngestColumn";
import { adjustmentOffer } from "../jobs/submission/adjustment-offer";
import { renewalOffer } from "../jobs/submission/renewal-offer";
import { SUBMISSION_SOURCE_ID } from "../domain/ingest/submission";
import { SubmissionSource } from "./ingest/SubmissionSource";
import { useIngest } from "../jobs/submission/useIngest";
import { INGEST_TEXT } from "../jobs/submission/submission-state";
import { isQuoteWritten, useQuoteWrite } from "../jobs/submission/useQuoteWrite";
import { knownValues } from "../domain/privacy/known-values";
import { dockLine } from "./chat/chat-reply";
import { useChatSettings } from "./chat/chat-settings";
import { conversationText, feedbackReport } from "./chat/feedback";
import type { FeedbackControl } from "./chat/FeedbackPanel";
import { DATA_CHOICE_NOTE } from "./chat/ChatSettings";
import type { SourceItem } from "./chat/SourcesPanel";
import type { ReportControl } from "./chat/ReportPanel";
import { useForms } from "./chat/useForms";
import { problemReport } from "../domain/session-log/report";
import { BUILD_VERSION } from "./build-version";
import { chatViews, type ChatPage } from "./chat/tool-handlers";
import { useChat, type KnownCase, type KnownForm } from "./chat/useChat";
import { useSources } from "./chat/useSources";
import type { ChatProposal, ChatState, StatusProposed, SubmissionData } from "../domain/chat/tool";
import { Composer } from "./Composer";
import { namesForSpeech } from "../domain/voice/names";
import { stateAfterRun } from "./chat/proposal-state";
import { MICROPHONE_OFF, useDictation } from "./voice/useDictation";
import { CompareVersions } from "./CompareVersions";
import { ContextPart } from "./ContextPart";
import type { UseEdits } from "./parts/FileViewer";
import { LeaveBox } from "./parts/LeaveBox";
import { focusTitle } from "./parts/PanelHeader";
import { RulesControlProvider, SourceReaderProvider, type RulesControl } from "./parts/source-reader";
import { Conversation } from "./Conversation";
import { chatGreetingText, greetingText, NothingRead } from "./EmptyPanels";
import { LoopFailure, LoopProgress, ProposalView, type GetQuote, type SessionItem } from "./Proposal";
import { readBackFieldLabel } from "../jobs/scheme/plain-read-back";
import { QuestionSetTree } from "./QuestionSetTree";
import type { QuestionSet } from "../domain/question-set/types";
import { answersReadInside } from "./rules/AnswersRead";
import { RuleTest } from "./rules/RuleTest";
import { plainText } from "./plain-text";
import { MOVE_NOTES_TEXT } from "../jobs/notes/move-notes";
import { DecisionNeeded, NoteDecision } from "./notes/NoteDecision";
import { NoteEditor } from "./notes/NoteEditor";
import { oldNoteWarnings } from "./notes/note-text";
import { NotesProvider, NotesScope } from "./notes/NoteMarks";
import { NotesFilePanel, useNotesFiles } from "./notes/NotesFilePanel";
import { useNotes, type NotesScheme } from "./notes/useNotes";
import { WhyChange } from "./notes/WhyChange";
import { RulesColumn } from "./rules/RulesColumn";
import { allBatchesDone, entryOf, incompleteImports } from "../domain/bundle/import-map";
import { RULES_VIEW_NOT_READ, useRules, type RulesData } from "../jobs/rules/useRules";
import { testChoices } from "../jobs/rules/rules-request";
import { useRulesRequest } from "../jobs/rules/useRulesRequest";
import { testReply } from "../jobs/rules/test-text";
import { useRequestedRun, type RequestedRun } from "../jobs/rules/useRequestedRun";
import { useRuleTest, type TestChoices } from "../jobs/rules/useRuleTest";
import { EmptyProposal } from "./StartingPoints";
import { SPEC_SOURCE_ID, specNotRead, specSources, type SpecContext } from "../jobs/build/spec-context";
import { SpecInContext } from "./build/SpecText";
import { BUILD_TEXT, BuildPanel, NO_ACTIVITY, type BuildHandOver } from "./build/BuildPanel";
import { buildIds } from "../domain/build/built-bundle";
import { FIND_ID, START_BUSY, SubjectBar } from "./SubjectBar";
import { SAVE_TEXT } from "../jobs/scheme/save-step";
import { isStepIncluded } from "../jobs/scheme/scheme-edit-proposal";
import { useCompareVersions } from "../jobs/scheme/useCompareVersions";
import { EDIT_TEXT, useComposerSender } from "./useComposerSender";
import { useConfirm } from "../jobs/useConfirm";
import { useLoop, type OpenSchemeRef } from "./useLoop";
import { useOpenScheme } from "../jobs/scheme/useOpenScheme";
import { useSchemeEdit } from "../jobs/scheme/useSchemeEdit";
import { useWriteResume } from "../jobs/scheme/useWriteResume";
import { WriteResume } from "./WriteResume";
import { WRITE_RESUME_TEXT } from "../jobs/scheme/write-resume";
import { notesWait, writeFinished, type StoredWritePlan } from "../domain/change/write-plan-store";
import { NOT_SCHEME_EDIT_TEXT, notSchemeEditRoute } from "../jobs/scheme/not-scheme-edit";
import { useJobs } from "../jobs/usage/useJobs";
import { UsagePage } from "./usage/UsagePage";
import { FindPersonal } from "./privacy/FindPersonal";
import { SpecificationPanel } from "./scheme-doc/SpecificationPanel";
import { TablesPanel } from "./scheme-doc/TablesPanel";
import { GeneratorPanel } from "./synthetic/GeneratorPanel";
import { Presentation } from "./synthetic/Presentation";
import { BULK_TEXT, checkTarget, useBulkCheck, withBulkCheck } from "./synthetic/useBulkCheck";
import { IngestScore } from "./synthetic/IngestScore";
import { useGenerator } from "./synthetic/useGenerator";
import { useIngestScore } from "./synthetic/useIngestScore";
import { usePresentation } from "./synthetic/usePresentation";
import { Workspace, type PanelStorage } from "./Workspace";

export type SessionHistory = {
  items: readonly SessionItem[];
  current?: string;
  // Absent while a specification build makes its calls, because a pick closes the build.
  select?: (id: string) => void;
};

// A panel that a button of the subject bar shows.
type PanelName = "compare" | "ingest" | "export" | "synthetic" | "specification" | "tables" | "endorsement-load" | "import" | "build";

// A control that leaves the view. It can drop work in progress, so the page asks first (slice 19 Task 24).
type Leave =
  | { to: "start" | "cases" | "case" | "usage" | "personal" }
  | { to: "proposal"; id: string }
  | { to: "panel"; panel: PanelName }
  | { to: "rules"; scheme: OpenSchemeRef }
  | { to: "open"; choice: SchemeChoice; purpose: FindPurpose }
  // A case of the search.
  | { to: "found"; found: FoundCase; kind: FindKind }
  | { to: "scheme-rules"; schemeId: number; name: string | null }
  | { to: "version"; version: QuestionSetVersion }
  // The Saved or the Published set of the scheme of a proposal. loaded is that proposal, when its button then goes.
  | { to: "read-again"; scheme: OpenSchemeRef; version: QuestionSetVersion; loaded?: string }
  // A change in words, from a page with no chat.
  | { to: "edit"; text: string }
  | { to: "sign-out"; go: () => void };

type Unsent = { has: boolean; count?: number };
const NOTHING_UNSENT: Unsent = { has: false };

export type LoopWorkspaceProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives the page a function that asks before go drops work in progress, such as a sign-out (slice 19 Task 24).
  askLeave?: MutableRefObject<((go: () => void) => void) | null>;
  // Gives the proposals of this session, the shown proposal, and the select action to the History control of the top bar.
  onHistory?: (history: SessionHistory) => void;
  // Gives the product name of the top bar the action of "Start". It does nothing on the first page.
  onHome?: (home: { go: () => void; off?: string }) => void;
  // Tests give a width and a storage double. The page measures the element and uses localStorage.
  width?: number;
  storage?: PanelStorage | null;
  // True when the page has the chat (slice 13 Task 10). See src/domain/chat/flag.ts.
  chat?: boolean;
  // The name of the signed-in user, for the author of a note. Undefined until the page read it.
  userName?: string;
};

// The subject bar and the workspace with the loops of this session: open a scheme, scheme edit, the
// rules view with its requests in words, and the compare of two versions.
// The loop state lives here, above Workspace, so the draft and the messages stay when the composer moves to the dock and back.
// All loops add to the one session list in useLoop.

const TEXT = {
  noSubmission: "No submission yet.",
  notExported: "No export yet.",
  noEndorsementFile: "No endorsement file loaded yet.",
  synthetic: "The answer sets are made up. They are not a source.",
  specification: "Assist read nothing for a proposal. The product specification makes its own read of the scheme.",
  tables: "Assist read nothing for a proposal. The export tables make their own read of the scheme.",
  personal: "The document is in the panel only. It is not a source.",
  usage: "The usage page reads log records only. It reads no scheme and no case.",
} as const;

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
const CHAT_VIEW_TEXT = {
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

type FindReads = { sources: Source[]; notRead: string[] };

// The reads of the find panel for Context: the case records of the scheme, then the client search.
function joinContext(a: FindReads, b: FindReads): FindReads {
  return { sources: [...a.sources, ...b.sources], notRead: [...a.notRead, ...b.notRead] };
}

const OTHER_MICROPHONE = {
  note: "The microphone of the note is on. Stop it first.",
  message: "The microphone of the message box is on. Stop it first.",
} as const;

// The ids of the rules, or null when a rule has no id that Assist can read. Then Assist cannot say that a rule is gone.
function ruleIdsOf({ rules, problems }: RulesData): number[] | null {
  const ids = [...rules.map(({ ruleId }) => ruleId), ...problems.map(({ ruleId }) => ruleId)];
  return ids.includes(null) ? null : (ids as number[]);
}

const withIssues = (proposal: Proposal, issues: readonly Issue[]): Proposal =>
  issues.length === 0 ? proposal : { ...proposal, action: { ...proposal.action, issues: [...proposal.action.issues, ...issues] } };

export function LoopWorkspace({ session, fetch, onSessionEnded, askLeave, onHistory, onHome, width, storage, chat: chatOn = false, userName }: LoopWorkspaceProps) {
  const loop = useLoop({ session });
  const scheme = useOpenScheme({ session, fetch, onSessionEnded, loop });
  // Browser storage of the import and of the write plan: the import map, the kept choices of the mapping review, and
  // the stored write plan of a scheme edit. Ids, names, hashes, and scheme configuration only.
  const mapStorage = useMemo(() => {
    if (storage !== undefined) return storage;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }, [storage]);
  // The stored write plan of the open scheme (slice 15 Task 12). After a failure or a reload, it shows what Assist wrote
  // and what it did not write, and the person can continue the write.
  // After a Publish continue, the published read becomes the open base, as the onPublished of the slice 2 Publish does.
  const replaceOpenBase = scheme.replaceBase;
  const currentOpenBase = scheme.currentBase;
  const onResumePublished = useCallback(
    (schemeId: number, set: QuestionSet, raw: unknown) => {
      const base = currentOpenBase();
      if (base && base.schemeId === schemeId) replaceOpenBase(base, set, raw);
    },
    [currentOpenBase, replaceOpenBase],
  );
  // The tables of the notes that a system id change could not prove (slice 13 Task 29).
  const notesFiles = useNotesFiles();
  const { add: onNotesFile } = notesFiles;
  const resume = useWriteResume({ session, fetch, storage: mapStorage, schemeId: scheme.subject?.schemeId, onPublished: onResumePublished, onNotesFile });
  const edit = useSchemeEdit({
    onNotesFile,
    writes: resume.recorder,
    session,
    fetch,
    loop,
    base: scheme.editBase,
    currentBase: scheme.currentBase,
    isOpenBase: scheme.isOpenBase,
    replaceBase: scheme.replaceBase,
    retireBase: scheme.retireBase,
    isRetired: scheme.isRetired,
    freshBase: scheme.freshBase,
    // Task T3b. A typed request that is not a scheme edit gives no proposal. A request for a submission opens the drop,
    // as the "Add a submission" button does. Each other reason gives a fixed reply, and the view from before the request
    // shows again. Both replies carry the model badge.
    onNotSchemeEdit: (reason, { token, method }) => {
      const route = notSchemeEditRoute(reason, scheme.subject !== undefined);
      if (route.kind === "open-drop" && loop.showIngest(token)) {
        closeFind();
        loop.say("assist", route.text, undefined, method);
        return;
      }
      const text = route.kind === "open-drop" ? NOT_SCHEME_EDIT_TEXT.noScheme : route.text;
      loop.settle(token, text, method);
    },
  });
  const rules = useRules({ session, fetch, onSessionEnded, loop });
  // The compare reads its own sets. It reads the lookups and insurers of the edit base, and never changes the base.
  const versions = useCompareVersions({ session, fetch, onSessionEnded, base: scheme.editBase });
  // The runs of Confirm live here, above Workspace, so a result stays when the person selects another proposal.
  const stepRunner = useConfirm(session.identity, session, userName);
  // The answer sets of the open scheme (slice 13 Task 37). They stay in its React state only. It writes nothing.
  const generator = useGenerator({ session, fetch, onSessionEnded, scheme: scheme.openChoice(), openId: scheme.openCount() });
  // The presentations of those answer sets (slice 13 Task 38). They stay in its React state only, and go with their set.
  const presentations = usePresentation({ session, fetch, onSessionEnded, generator: generator.state, schemeId: scheme.subject?.schemeId });
  // The check of the answer sets with SchemeServe (slice 13 Task 40). Only its button starts it. While it runs, the page
  // waits as during a Confirm.
  const bulkCheck = useBulkCheck({ session, fetch, onSessionEnded, target: checkTarget(scheme.openChoice(), generator.state) });
  const confirmer = withBulkCheck(stepRunner, bulkCheck);
  // An open find panel closes, because another scheme drops the sets and the result.
  const startCheck = () => {
    closeFind();
    bulkCheck.start();
  };
  // The proposals whose Load again the person used. Part 4 then hides it.
  const [loadedAgain, setLoadedAgain] = useState<ReadonlySet<string>>(() => new Set());
  // The one open case of the workspace. The subject bar shows its chip whenever a case is open.
  const cases = useOpenCase({ session, fetch, onSessionEnded });
  // The question text for the answers of the open case. It uses the Published set of the open scheme when it can.
  const caseQuestions = useCaseQuestions({
    session,
    fetch,
    onSessionEnded,
    openCase: cases.openCase,
    clientOf: cases.clientOf,
    schemeSet: caseSchemeSet(cases.openCase?.record.schemeId, scheme.subject, scheme.status, scheme.openedSet),
    active: loop.view.kind === "case",
  });
  // The case of the rule test belongs to the open of the scheme whose rules the view shows.
  // The test reads the open case. Its case id box opens a case through useOpenCase.
  const ruleTest = useRuleTest({
    session,
    fetch,
    onSessionEnded,
    scheme: rules.data?.scheme,
    openCase: cases.openCase,
    open: openCaseAsking,
    active: loop.view.kind === "rules",
  });
  // A request in words on the rules view. It acts only while the rules view shows.
  // A test request fills the inputs, reads the case, and asks for a run. The run starts when the case is loaded.
  const pendingRun = useRef<RequestedRun | null>(null);
  const requests = useRulesRequest({
    session,
    fetch,
    onSessionEnded,
    loop,
    data: loop.view.kind === "rules" ? rules.data : undefined,
    onTest: async (request, client) => {
      const openId = rules.data?.scheme.openId;
      if (openId === undefined) return false;
      pendingRun.current = { openId, caseId: request.caseId };
      return ruleTest.readCase(String(request.caseId), testChoices(request), client);
    },
  });
  const { environment, readOnly } = session.identity;
  // The status change of the open case. A pick adds a proposal to the session. Only its Confirm writes.
  const openCaseNow = cases.open;
  // The usage jobs of the requests in words on cases (slice 14 Task 13). A status proposal keeps the job of its request.
  // A case, a search, and a status that the person picks by hand have no job.
  const caseJobs = useJobs("case", session, fetch);
  const statusChange = useStatusChange({
    session,
    jobs: caseJobs,
    loop,
    openCase: cases.openCase,
    isOpen: cases.isOpen,
    isReading: cases.state.kind === "reading",
    readCaseAgain: async (caseId, client) => {
      const result = await openCaseNow(caseId, { openSchemeId: scheme.subject?.schemeId, otherScheme: "open" }, client);
      return result.kind === "open" ? result.openCase : undefined;
    },
    pickAgain: (target, again) => void pickStatus(target, undefined, again),
  });
  // The consequences block of each status proposal: the rule test of the case at the target status. Plan Task 11.
  const consequences = useConsequences({ session, fetch, onSessionEnded });
  // The case records of the open scheme in the find panel. They read only while the find panel shows.
  const caseList = useCaseList({
    session,
    fetch,
    onSessionEnded,
    schemeId: scheme.subject?.schemeId,
    active: loop.view.kind === "find",
  });
  // The submission and the manual form of the open scheme (slice 5 Task 3). The submission, the defaults, and the
  // answers stay in its React state. A change of scheme clears it.
  // The count of the Publish runs of each scheme in this page. A new one makes the check of an open form old (slice 13 Task 47).
  const [publishes, setPublishes] = useState<ReadonlyMap<number, number>>(() => new Map());
  // A Publish with an unclear outcome counts too, because SchemeServe may have changed the set.
  const countPublish = (schemeId: number | undefined, state: string | undefined) => {
    if (schemeId === undefined || state === undefined || state === "not run" || state === "pending") return;
    setPublishes((current) => new Map(current).set(schemeId, (current.get(schemeId) ?? 0) + 1));
  };
  // The data choice of the chat. The submission panel obeys it too (slice 13 Task 44). A page with no chat has no such choice.
  const { accountId, userId } = session.identity;
  const chatSettings = useChatSettings(mapStorage, `${environment}/${accountId}/${userId}`);
  const ingest = useIngest({
    session,
    fetch,
    onSessionEnded,
    schemeId: scheme.subject?.schemeId,
    publishes: publishes.get(scheme.subject?.schemeId ?? -1),
    ...(chatOn ? { data: chatSettings.data, dataNow: chatSettings.dataNow } : {}),
  });
  // The new business proposal of the submission (slice 5 Task 14). It uses the one step runner of the workspace, so
  // one run goes at a time. Only its Confirm button writes.
  // A "Continue" of a stopped write can publish, so Confirm waits for it too.
  const quoteWrite = useQuoteWrite({ session, fetch, onSessionEnded, loop, confirmer: { ...confirmer, running: confirmer.running || resume.continuing }, ingest, userName });
  // The export of the open scheme. It only reads. The bundle stays in memory until the download starts.
  const exporter = useExport({ session, fetch, onSessionEnded });
  // The import of a bundle (slice 7 Task 6). It is offered only in a session that can write, with no scheme open. The
  // loaded bundle and its mappings go when the person leaves the import view.
  const importShown = loop.view.kind === "import";
  const importJob = useImportJob({ session, fetch, confirmer, storage: mapStorage, onSessionEnded, shown: importShown, say: (text) => loop.say("assist", text) });
  const importRun = importJob.runner;
  // Slice 2a Task 16: each import of the open scheme on this environment that did not finish, from the import maps in
  // browser storage. The scan runs again for each open of the scheme and after each change of the import map in this
  // tab. A change of a map in another tab shows after the scheme opens again.
  const rulesSchemeId = rules.data?.scheme.schemeId;
  const rulesOpenId = rules.data?.scheme.openId;
  const incomplete = useMemo(
    () => (rulesSchemeId === undefined ? [] : incompleteImports(mapStorage, environment, rulesSchemeId)),
    // rulesOpenId and importRun.map are not read here. Each change of them means that the stored maps may differ.
    [mapStorage, environment, rulesSchemeId, rulesOpenId, importRun.map],
  );
  // Slice 11 Task 15: the build panel stays, hidden, while the import panel shows, so that the person can go back with
  // every choice. It goes when another view shows. The bundle ids stay for the session of the page, in memory only.
  const [buildOpen, setBuildOpen] = useState(false);
  const buildShown = loop.view.kind === "build";
  const buildJobs = useJobs("build", session, fetch);
  const [builtIds] = useState(() => buildIds());
  // Slice 11 Task 22: a build of several minutes must not go with no word to the person. While it makes a call, each control
  // that closes it is off. After that, such a control asks first, when the build has results that are only in this page.
  // Since slice 19 Task 24, one question does this for all work in progress.
  const [activity, setActivity] = useState(NO_ACTIVITY);
  const [buildContext, setBuildContext] = useState<SpecContext>();
  const leaving = useLeave();
  const { stay } = leaving;
  useEffect(() => {
    if (importShown || buildShown) return;
    setBuildOpen(false);
    setActivity(NO_ACTIVITY);
    setBuildContext(undefined);
  }, [importShown, buildShown]);
  // The endorsement load of the open scheme (slice 11 Task 3). It reads with GET only. The file and the reads stay in
  // its React state, and go when the person leaves the view.
  // Its reads go through the read queue of the bundle export, so one queue paces every read of the open scheme.
  const endorsementLoader = useEndorsementLoad({ session, queue: exporter.queue, onSessionEnded, schemeId: scheme.subject?.schemeId });
  const clearEndorsementLoad = endorsementLoader.clear;
  // The write of the load (slice 11 Task 4). Only the Confirm of the load panel starts it. It runs with the one step
  // runner of the workspace, and its reads go through the same read queue.
  const endorsementWriter = useEndorsementWrite({ session, fetch, confirmer, queue: exporter.queue, storage: mapStorage });
  // An import run waits for the lock of the browser before its Confirm starts. importRun.running covers that wait.
  // An endorsement load waits for the lock of the browser too (endorsementWriter.running).
  // The rules for "off" are in src/jobs/off.ts. The page gives the facts, in three steps, because the later hooks need the
  // first answers. These reasons are not in that module yet: what blocks the chat and the microphone (slice 19 Task 21).
  const runFacts = {
    editBusy: edit.busy,
    confirming: confirmer.running,
    importRunning: importRun.running,
    endorsementsWriting: endorsementWriter.running,
    viewRunning: loop.view.kind === "running",
    buildOpen,
    buildRunning: activity.running,
    buildHasResults: activity.results !== undefined || activity.rules !== undefined || activity.ratings !== undefined || activity.documents !== undefined,
  };
  const importOff = isImportOff(runFacts);
  const writes = stepRunner.running || importRun.running || endorsementWriter.running || resume.continuing;
  // "Open or find" during a run opens the scheme search only. The panel in view stays.
  const findKeepsPanel = confirmer.running || importRun.running || endorsementWriter.running || loop.view.kind === "running";
  const buildHeld = isBuildHeld(runFacts);
  // The import made the whole scheme: the map has the scheme that the run created, the batch total, and that many done
  // batches. The map can be in memory only, so this reads the map and not browser storage. An import into an existing scheme
  // does not count, because it does not move the question set.
  const isBuildKept = (bundleId: string | undefined): boolean => {
    const map = bundleId === undefined ? undefined : importRun.mapFor(bundleId, environment);
    return map !== undefined && entryOf(map, mappingKey("scheme", map.bundleId))?.how === "created" && allBatchesDone(map);
  };
  // What the person did not finish, at this moment (slice 19 Task 24). src/jobs/leave.ts says which of it a click drops.
  const importWork = useRef<ImportWork>();
  const reportImport = useCallback((work: ImportWork | undefined) => void (importWork.current = work), []);
  function workNow(): InProgress {
    const { submission, exports, endorsements, endorsementLoad, synthetic, specification, tables, personal } = unsent.current;
    const isOpen = ({ has, count }: Unsent) => has && count !== 0;
    const built = (part: { bundleId?: string } | undefined) => buildOpen && part !== undefined && !isBuildKept(part.bundleId);
    const { results, changes, rules, ratings, documents } = activity;
    // A proposal that Confirm can still run. A new open of the scheme ends that.
    const waits = readOnly ? undefined : loop.proposals.filter(({ proposal: { id } }) => edit.isCurrent(id) && !confirmer.runs.has(id)).at(-1);
    const { state: generated } = generator;
    const noteEditor = notes.hold.current;
    const noteState = noteEditor?.state();
    const isCleaning = ingest.state.kind === "cleaning";
    return {
      import: importWork.current && { ...importWork.current, kept: importJob.areChoicesKept() },
      build: { sections: built(results) ? (results?.sections ?? 0) : 0, changes: built(changes) ? (changes?.count ?? 0) : 0, plan: buildOpen && activity.plan, running: buildOpen && activity.running, reading: buildOpen && activity.reading },
      rules: built(rules) ? rules : undefined,
      ratingEdits: built(ratings) ? ratings?.count : undefined,
      documents: built(documents) ? documents?.count : undefined,
      endorsementExport: isOpen(endorsements),
      endorsementLoad: endorsementLoad.has ? (endorsementLoad.count ?? 1) : 0,
      endorsementRun: endorsementRun(),
      answerForm: isOpen(synthetic),
      answerSets: generated.status === "ready" ? (generated.run?.sets.length ?? 0) : 0,
      submissionInput: !isCleaning && isOpen(submission),
      cleanCopy: isCleaning && isOpen(submission),
      submission: ingest.state.kind === "empty" || isQuoteWritten(quoteWrite) ? undefined : { form: ingest.state.submission === null, answers: ingest.ownAnswers, isEdited: ingest.isEdited },
      personal: isOpen(personal),
      ratingFileEdits: exports.has ? (exports.count ?? 0) : 0,
      specification: isOpen(specification),
      tables: isOpen(tables),
      proposal: waits?.number,
      note: noteState === "busy" ? "saving" : noteState === "ask" && noteEditor?.hasText() ? "text" : undefined,
      notesFile: notesFiles.canLose || noteEditor?.hasFile() === true,
      message: loop.draft.trim() !== "",
      report: forms.hasOwnWords,
      write: writes,
    };
  }
  // The result of an endorsement load goes when its panel closes, because the file goes.
  function endorsementRun(): InProgress["endorsementRun"] {
    const schemeId = scheme.subject?.schemeId;
    const load = schemeId === undefined ? undefined : endorsementLoader.stateFor(schemeId);
    return schemeId !== undefined && load?.status === "ready" ? runWork(endorsementWriter.stateFor(schemeId, load.loadId)) : undefined;
  }
  // What the click closes. undefined: nothing closes, because the panel that it shows is in view now, or because the panel in
  // view stays during a run.
  function exitOf(leave: Leave): Exit | undefined {
    const ofScheme = (schemeId: number): Exit => (schemeId === scheme.subject?.schemeId ? "version" : "scheme");
    switch (leave.to) {
      case "sign-out":
        return "page";
      case "start":
        return "scheme";
      case "open":
        return ofScheme(leave.choice.schemeId);
      case "scheme-rules":
        return ofScheme(leave.schemeId);
      case "version":
      case "read-again":
        return "version";
      case "panel": {
        if (view.kind === leave.panel) return undefined;
        return leave.panel === "import" || leave.panel === "build" ? "panel" : "view";
      }
      case "cases":
        return view.kind === "find" || findKeepsPanel ? undefined : "view";
      case "found":
        return leave.found.row.schemeId !== scheme.subject?.schemeId ? "scheme" : view.kind === "case" ? undefined : "view";
      case "case":
      case "usage":
      case "personal":
        return view.kind === leave.to ? undefined : "view";
      default:
        return "view";
    }
  }
  // Each control that leaves a view uses this. It asks one time when the click drops work, and else it goes at once.
  function askLeaveTo(leave: Leave, onGo?: () => void) {
    const exit = exitOf(leave);
    if (buildHeld && exit !== "page" && exit !== "panel" && exit !== undefined) return;
    leaving.ask(exit && leaveQuestion(exit, workNow()), () => {
      onGo?.();
      leaveToNow.current(leave);
    });
  }
  // The question holds the name of the control, not a function. So the answer uses the state of the page at the answer, not
  // at the question.
  const statusHeld = useRef<object>();
  const latestWork = useRef(workNow);
  latestWork.current = workNow;
  const leaveToNow = useRef(leaveTo);
  leaveToNow.current = leaveTo;
  function leaveTo(leave: Leave) {
    // The click shows another part of the page, so the search over the page closes.
    if (leave.to !== "sign-out") closeFind();
    switch (leave.to) {
      case "start":
        if (startOff || !loop.showStart()) return;
        closeCase();
        scheme.clear();
        return;
      case "cases":
        setFindTab("scheme");
        if (!findKeepsPanel) loop.showFind();
        return;
      case "found":
        void openFound(leave.found, leave.kind);
        return;
      case "case":
        if (!showCaseOff) loop.showCase();
        return;
      case "usage":
        if (!usageOff) loop.showUsage();
        return;
      case "personal":
        if (!usageOff) loop.showPersonal();
        return;
      case "proposal":
        select(leave.id);
        return;
      case "panel":
        showPanel[leave.panel]?.();
        return;
      case "rules":
        if (!rulesOff) void rules.open(leave.scheme);
        return;
      case "open":
        void openChoice(leave.choice, leave.purpose);
        return;
      case "scheme-rules":
        void openSchemeRules(leave.schemeId, leave.name);
        return;
      case "version":
        void scheme.changeVersion(leave.version);
        return;
      case "read-again": {
        const { loaded } = leave;
        if (loaded !== undefined) setLoadedAgain((current) => new Set(current).add(loaded));
        void scheme.open({ ...leave.scheme, version: leave.version }, undefined, { exact: true });
        return;
      }
      case "edit":
        void edit.send(leave.text);
        return;
      case "sign-out":
        leave.go();
    }
  }
  // Slice 14 Task 16: the usage page opens for an AdmSuperUser only. It is off while a run is in progress.
  const usageOff = isUsageOff(runFacts);
  const onUsage = isAdmSuperUser(session.identity.accessGroup) ? () => askLeaveTo({ to: "usage" }) : undefined;
  // Any run that starts or ends closes the question, because the question was about the work of that moment. The person uses the
  // control again.
  useEffect(() => stay(), [usageOff, writes, stay]);
  // The heading of the panel in view. It is in the band above the panel, in the same section.
  const headingInView = () => {
    const headings = panel.current?.closest("section")?.querySelectorAll<HTMLElement>("h1[tabindex='-1']") ?? [];
    return [...headings].find((item) => item.closest("[hidden]") === null);
  };
  const endorsementLoadShown = loop.view.kind === "endorsement-load";
  useEffect(() => {
    if (!endorsementLoadShown) clearEndorsementLoad();
  }, [endorsementLoadShown, clearEndorsementLoad]);
  // The Client name tab of the find panel. The client names and the search text stay in its React state.
  const clientSearch = useClientSearch({ session, fetch, onSessionEnded });
  // The tab of the find panel. It stays when the find panel shows again.
  const [findTab, setFindTab] = useState<FindTab>("scheme");
  // "Open or find" (slice 19 Task 30): one search for schemes and cases, over the page. The page below keeps its state, so the
  // open and the close of it ask nothing. The "Update rules" starting point opens it with the purpose "rules": the pick then
  // opens the scheme as usual and shows its rules view.
  const find = useFind({ session, fetch, onSessionEnded });
  const [finding, setFinding] = useState<{ purpose: FindPurpose; byChat: boolean } | undefined>(undefined);
  const findButton = useRef<HTMLButtonElement>(null);
  const findPicked = useRef(false);
  const openFind = (purpose: FindPurpose, byChat = false) => setFinding((now) => (now?.purpose === purpose ? now : { purpose, byChat }));
  const closeFind = () => setFinding(undefined);
  // The "Quote a case from a submission" starting point. With a scheme open, it opens the submission drop, as "Add a
  // submission" in the subject bar does. With no scheme open, it opens the search, and the pick opens the drop.
  function findForSubmission() {
    if (scheme.subject) {
      closeFind();
      loop.showIngest();
      return;
    }
    openFind("submission");
  }
  async function openChoice(choice: SchemeChoice, purpose: FindPurpose) {
    const opened = await scheme.open(choice);
    if (purpose === "rules" && opened) await rules.open(opened);
    if (purpose === "submission" && opened) loop.showIngest();
  }
  // A case opens at its latest record, because a change of status works on that one. So the page says when the person looked for an
  // earlier record. The question before this open covered the scheme of the case.
  async function openFound({ row }: FoundCase, kind: FindKind) {
    const opened = await openCaseById(row.caseId, { agreed: row.schemeId });
    if (kind !== "record" || opened === undefined || !("record" in opened)) return;
    const latest = opened.record.caseRecordId;
    if (latest !== row.caseRecordId) loop.say("assist", FIND_WORDS.earlierRecord(row.caseRecordId, latest));
  }
  // The control of a refused case: open the case's scheme by the open path of the subject bar, then read its rules.
  async function openSchemeRules(schemeId: number, name: string | null) {
    const opened = await scheme.open({ schemeId, name: name ?? "", version: scheme.subject?.version ?? DEFAULT_VERSION });
    if (opened) await rules.open(opened);
  }
  // Opens a case that the person asked for. Only the read shows the scheme of the case, so the question comes after the read and
  // before the case replaces the open one. A failed read keeps an open case that has a status proposal. statusHeld says so during the read.
  // agreed is the scheme that the person already agreed to open.
  async function openCaseAsking(caseId: number, options: OpenOptions, client?: ApiClient, agreed?: number): Promise<OpenCaseResult> {
    const held = statusOpen() === undefined && statusHeld.current === undefined ? undefined : {};
    statusHeld.current = held;
    const agrees = (otherScheme: OtherScheme | null) =>
      new Promise<boolean>((resolve) => leaving.ask(otherScheme && otherScheme.schemeId !== agreed ? leaveQuestion("scheme", latestWork.current()) : undefined, () => resolve(true), () => resolve(false)));
    try {
      return await cases.open(caseId, { agrees, keepOnFailure: held !== undefined, ...options }, client);
    } finally {
      if (statusHeld.current === held) statusHeld.current = undefined;
    }
  }
  // The find panel: a picked row or the Case id tab. A case on another scheme, or with no scheme open, opens its scheme too,
  // with the Published question set. Then the case view takes the proposal column again.
  // A request in words passes the method of its model, for the badge of the reply. With quiet, the open says nothing
  // when it ends, and the caller says what it did. byChat: the chat opens no case over work, so the page does not ask.
  // client is the client of the usage job of the request. It gives the open
  // case, the reason of a failed open, or undefined.
  async function openCaseById(
    caseId: number,
    options: { method?: Method; quiet?: boolean; client?: ApiClient; byChat?: boolean; agreed?: number; focus?: boolean } = {},
  ): Promise<OpenCase | { failed: string } | { stayed: true } | undefined> {
    // With focus, the button that opened the case goes away. So the focus goes to the heading, and again when the heading of the
    // open case replaces it. It does not move when the person put it in another place.
    const focusCase = () => {
      const { activeElement } = document;
      if (options.focus && (activeElement === null || activeElement === document.body || activeElement === headingInView())) focusHeading.current = true;
    };
    if (options.focus) focusHeading.current = true;
    loop.showCase();
    const open = options.byChat ? cases.open : openCaseAsking;
    const result = await open(caseId, { openSchemeId: scheme.subject?.schemeId, otherScheme: "open" }, options.client, options.agreed);
    // The person stays. The case that was open shows again. With none, the find panel does.
    if (result.kind === "declined") {
      const isBack = cases.stateNow().kind === "open";
      if (isBack) loop.showCase();
      if (isBack || loop.showFind()) focusHeading.current = true;
      return { stayed: true };
    }
    if (result.kind === "failed") {
      focusCase();
      if (!options.quiet) loop.say("assist", result.text, undefined, options.method);
      return { failed: result.text };
    }
    if (result.kind !== "open") return undefined;
    const { otherScheme } = result;
    if (otherScheme) await scheme.open({ schemeId: otherScheme.schemeId, name: otherScheme.name ?? "", version: DEFAULT_VERSION }, options.client);
    // A later open of another case replaced this one while its scheme opened. That open says what it read.
    if (!cases.isOpen(result.openCase.openId)) return undefined;
    if (options.quiet) return result.openCase;
    focusCase();
    loop.showCase(openCaseReply(result.openCase, readOnly), options.method);
    return result.openCase;
  }
  // A case belongs to its scheme. When the person opens another scheme, the case closes.
  const subjectSchemeId = scheme.subject?.schemeId;
  const caseSchemeId = cases.openCase?.record.schemeId;
  const closeCase = cases.close;
  const lastSubject = useRef(subjectSchemeId);
  useEffect(() => {
    if (lastSubject.current === subjectSchemeId) return;
    lastSubject.current = subjectSchemeId;
    if (caseSchemeId !== undefined && caseSchemeId !== subjectSchemeId) closeCase();
  }, [subjectSchemeId, caseSchemeId, closeCase]);
  const { view } = loop;
  // The last open of the open scheme, for its rules view. The last proposal of the scheme belongs to its last open.
  const subjectRef =
    scheme.status === "opened" && subjectSchemeId !== undefined
      ? [...loop.proposals].reverse().find((item) => item.scheme?.schemeId === subjectSchemeId)?.scheme
      : undefined;
  const caseSchemeRef = caseSchemeId === subjectSchemeId ? subjectRef : undefined;
  // A pick of a status: from the picker, or from a request in words with the case that it opened. Both build the
  // proposal through the same pick, so before comes from the record, and start the consequences block.
  function pickStatus(target: TargetStatus, via?: Parameters<typeof statusChange.pick>[1], byChat?: Parameters<typeof statusChange.pick>[2]) {
    const openCase = via?.openCase ?? byChat?.openCase ?? cases.openCase;
    const id = statusChange.pick(target, via, byChat);
    const job = via?.job ?? byChat?.job;
    if (id !== undefined && openCase) consequences.start(id, openCase, target, { rulesData: rules.data, schemeRef: caseSchemeRef }, job && caseJobs.clientOf(job));
    return id;
  }
  // A pick by the person replaces the status proposal that waits, and the conversation says so. The same status changes nothing:
  // same then gets that proposal. The result is the id of the new proposal.
  function pickByPerson(target: TargetStatus, same: (number: number, id: string) => void, via?: Parameters<typeof statusChange.pick>[1]): string | undefined {
    const number = statusOpen();
    const waits = statusChange.openProposal();
    if (number !== undefined && waits !== undefined && statusChange.targetOf(waits) === target) {
      same(number, waits);
      return waits;
    }
    const id = pickStatus(target, via);
    if (id !== undefined && number !== undefined) loop.say("assist", STATUS_CHANGE_TEXT.replaces(number), id);
    return id;
  }
  // A request in words on cases, while the find panel, the case view, or a status proposal shows (Task 16).
  // Each kind sets the same controls as the person would, so each control stays editable after it.
  const caseRequest = useCaseRequest({
    session,
    jobs: caseJobs,
    loop,
    context: () => ({
      environment,
      canWrite: !readOnly,
      accessGroup: session.identity.accessGroup,
      schemeId: scheme.subject?.schemeId ?? null,
      caseId: cases.openCase?.caseId ?? null,
    }),
    openProposal: statusChange.openProposal,
    viewKey: () => `${loop.view.kind}|${scheme.subject?.schemeId ?? ""}|${cases.openCase?.caseId ?? ""}`,
    handlers: {
      list: (request, reply, method, job) => {
        const filters = listFilters(request);
        setFindTab("scheme");
        // The list reads only while the find panel shows. A run that keeps the panel leaves the read to the next show.
        if (loop.showFind()) void caseList.show(filters, caseJobs.clientOf(job)).then((failed) => caseJobs.end(job, failed ? "failed" : "not-confirmed"));
        else {
          caseList.setFilter(filters);
          caseJobs.end(job, "not-confirmed");
        }
        loop.say("assist", reply, undefined, method);
      },
      search: (text, reply, method, job) => {
        setFindTab("client");
        loop.showFind();
        void clientSearch.searchFor(text, caseJobs.clientOf(job)).then((failed) => caseJobs.end(job, failed ? "failed" : "not-confirmed"));
        loop.say("assist", reply, undefined, method);
      },
      open: async (caseId, method, job) => {
        closeFind();
        const result = await openCaseById(caseId, { method, client: caseJobs.clientOf(job) });
        caseJobs.end(job, result && "failed" in result ? "failed" : "not-confirmed");
      },
      propose: async (request, method, job) => {
        const caseId = request.caseId;
        const stop = (text: string, outcome: JobOutcome = "not-confirmed") => {
          caseJobs.end(job, outcome);
          loop.say("assist", text, undefined, method);
        };
        // useCaseRequest gives the open case id to a request with none. The check refused a request with no case.
        if (caseId === undefined) return stop(CASE_REQUEST_TEXT.noProposal);
        const open = cases.openCase;
        const opened = open?.caseId === caseId ? undefined : await openCaseById(caseId, { method, quiet: true, client: caseJobs.clientOf(job) });
        if (opened && "failed" in opened) return stop(`${opened.failed} ${CASE_REQUEST_TEXT.noProposal}`, "failed");
        if (opened && "stayed" in opened) return stop(CASE_REQUEST_TEXT.stayed(caseId));
        const openCase = opened ?? open;
        // Another open replaced this one, or the open stopped.
        if (!openCase || openCase.caseId !== caseId) {
          return stop(`Case ${caseId} did not open. ${CASE_REQUEST_TEXT.noProposal} Send the request again.`);
        }
        const refusal = statusRefusal(session, request.status, openCase);
        if (refusal !== undefined) return stop(`${CASE_REQUEST_TEXT.noProposal} ${refusal}`);
        const same = (number: number) => stop(CASE_REQUEST_TEXT.sameStatus(number, caseId, request.status));
        const id = pickByPerson(request.status, same, {
          openCase,
          method,
          job,
          reply: ({ referred, ready }) => proposeReply({ caseId, status: request.status, opened: opened !== undefined, referred, ready }),
        });
        if (id === undefined) stop(`${CASE_REQUEST_TEXT.noProposal} Nothing changed.`);
      },
    },
  });
  // "Test the rules on this case": the rules view of the case's scheme on its Test tab. The rule test reads the open
  // case by itself while the rules view shows (useRuleTest). The tab changes only when the rules view shows.
  const showTestTab = requests.showTest;
  async function testRulesOnCase(ref: OpenSchemeRef) {
    if (confirmer.running) return;
    if (await rules.open(ref)) showTestTab();
  }
  // While a loop or a Confirm runs, the case chip does nothing.
  const showCaseOff = isShowCaseOff(runFacts);
  // "Compare versions" in the subject bar: the compare view of the open scheme takes the proposal column.
  const compareSchemeId = scheme.subject?.schemeId;
  const startCompare = versions.start;
  const showCompare = loop.showCompare;
  // It is off while any run is in progress: an open, a scheme edit, or a Confirm.
  const schemeFacts = { ...runFacts, schemeOpening: scheme.status === "opening", resuming: resume.continuing };
  const compareOff = isCompareOff(schemeFacts);
  // The test of the ingestion with a made-up document (slice 13 Task 39). Its known answers stay in its React state only.
  const showScore = () => {
    if (!loop.showIngest()) return false;
    closeFind();
    focusHeading.current = true;
    return true;
  };
  const ingestScore = useIngestScore({ ingest, environment, generator: generator.state, isBusy: isScoreTestOff(schemeFacts), show: showScore });
  const onCompare =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          void startCompare(compareSchemeId);
          showCompare();
        }
      : undefined;

  const replies = loop.messages.filter((message) => message.speaker === "assist");
  const lastMessage = replies.length > 0 ? replies[replies.length - 1] : undefined;
  const firstText = chatOn ? chatGreetingText(environment) : greetingText(environment);
  // A chat reply shows in the dock after its end only. See chat-reply.ts.
  const lastReply = typeof lastMessage?.chat === "object" ? dockLine(lastMessage.chat) : (lastMessage?.text ?? firstText);
  // useMemo keeps the same list while the proposals are the same, so the History report below runs only on a change.
  const items: SessionItem[] = useMemo(
    () => loop.proposals.map(({ number, proposal }) => ({ id: proposal.id, number, title: proposal.title })),
    [loop.proposals],
  );
  const shown = view.kind === "proposal" ? loop.proposals.find((item) => item.proposal.id === view.id) : undefined;

  // The tree reads the parsed set from memory. A set that does not parse has none, so it shows no tree.
  // useMemo keeps the same element while the set is the same, so a composer keystroke does not render the tree.
  // After a save that passed, the tree of that proposal shows the set that Core returned.
  const questionSet = (shown && edit.savedSets.get(shown.proposal.id)) ?? shown?.questionSet;
  const schemeOfShown = shown?.scheme;
  const shownSchemeId = schemeOfShown?.schemeId ?? null;
  const landingIds = shown?.plain?.pageIds;
  const landingWaits = shown !== undefined && confirmer.runs.get(shown.proposal.id)?.kind !== "finished";
  const landing = useMemo(() => (landingIds === undefined ? undefined : { pageIds: new Set(landingIds), isWaiting: landingWaits }), [landingIds, landingWaits]);
  const tree = useMemo(
    () =>
      questionSet ? (
        <NotesScope schemeId={shownSchemeId}>
          <QuestionSetTree set={questionSet} landing={landing} />
        </NotesScope>
      ) : undefined,
    [questionSet, shownSchemeId, landing],
  );
  const openRules = rules.open;
  const schemeSource = schemeOfShown
    ? { ...schemeOfShown, set: questionSet, tree, onRules: () => void openRules(schemeOfShown) }
    : undefined;

  // The notes of the open scheme (slice 13 Task 28). After a save of the set, the base has the new set. The lists of the rules
  // and of the endorsements come from the rules view, once it read them.
  const { openedSet } = scheme;
  const openedName = scheme.subject?.name;
  const notedSet = scheme.editBase?.set ?? openedSet?.set ?? null;
  const notedRules = rules.data?.scheme.schemeId === openedSet?.schemeId ? rules.data : undefined;
  const notesScheme = useMemo<NotesScheme | undefined>(
    () =>
      openedSet && openedName !== undefined
        ? {
            opened: openedSet,
            name: openedName,
            items: {
              schemeId: openedSet.schemeId,
              set: notedSet,
              isPublished: openedSet.version === "published",
              ruleIds: notedRules ? ruleIdsOf(notedRules) : null,
              // SchemeServe can hide the endorsements of another account, so a list of them is then not whole.
              endorsementIds: (!notedRules?.scheme.otherAccount && notedRules?.checkSources.library?.map(({ endorsementLibId }) => endorsementLibId)) || null,
            },
          }
        : undefined,
    [openedSet, openedName, notedSet, notedRules],
  );
  const resumeEntry = resume.entry;
  const notesHeld = resumeEntry !== undefined && notesWait(resumeEntry.plan);
  const notes = useNotes({ session, fetch, scheme: scheme.status === "opened" ? notesScheme : undefined });
  useEffect(() => {
    if (askLeave === undefined) return;
    askLeave.current = (go) => askLeaveTo({ to: "sign-out", go });
    return () => void (askLeave.current = null);
  });
  // A question about a note that Assist saves is about its result, and the result is here now.
  const noteSaves = notes.isSaving;
  useEffect(() => {
    if (!noteSaves) stay();
  }, [noteSaves, stay]);
  const loadedNotes = notes.load.kind === "ready" && notes.scheme?.items.schemeId === shownSchemeId ? notes.load.notes : undefined;
  const newQuestions = edit.newQuestions;
  const proposalOfShown = shown?.proposal;
  const noteWarnings = useMemo(() => {
    const added = proposalOfShown && loadedNotes && newQuestions(proposalOfShown.id);
    return added ? oldNoteWarnings(loadedNotes, added.names, added.set) : [];
  }, [proposalOfShown, loadedNotes, newQuestions]);

  // Slice 7 Task 19: with a scheme open, a rules card of Context opens the rules view of that scheme, at Saved or Published. The control is off
  // while a loop or a Confirm runs. While the rules view shows, the cards have no Rules control.
  const openRef = view.kind === "rules" ? undefined : subjectRef;
  const rulesOff = isRulesOff(runFacts);
  const askNow = useRef(askLeaveTo);
  askNow.current = askLeaveTo;
  const rulesControl = useMemo<RulesControl | undefined>(
    () =>
      openRef
        ? {
            schemeId: openRef.schemeId,
            disabled: rulesOff,
            open: () => {
              if (!rulesOff) askNow.current({ to: "rules", scheme: openRef });
            },
          }
        : undefined,
    [openRef, rulesOff],
  );

  // A pick in History or in the "This session" strip moves focus to the heading of its proposal, after the panel
  // shows it.
  const panel = useRef<HTMLDivElement>(null);
  const focusHeading = useRef(false);
  const loopSelect = loop.select;
  const select = useCallback(
    (id: string) => {
      focusHeading.current = true;
      loopSelect(id);
    },
    [loopSelect],
  );

  const shownId = shown?.proposal.id;
  // The top bar gets a function that stays the same, so a render of the workspace does not render the top bar again.
  const pick = useRef((id: string) => select(id));
  pick.current = (id) => (id === shownId ? select(id) : askLeaveTo({ to: "proposal", id }));
  const pickFromHistory = useCallback((id: string) => pick.current(id), []);
  useEffect(() => {
    onHistory?.({ items, current: shownId, ...(buildHeld ? {} : { select: pickFromHistory }) });
  }, [items, shownId, pickFromHistory, buildHeld, onHistory]);
  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    focusTitle(headingInView());
  });

  const { subject } = scheme;
  const ingestRuns = ingest.state.kind === "loading" || ingest.state.kind === "mapping" || ingest.retrying.size > 0;
  const exportReads = scheme.subject !== undefined && exporter.stateFor(scheme.subject.schemeId).status === "reading";
  // Slice 13 Task 10: the chat. It opens a scheme with the open of this page, and never over work that the open drops.
  const chatOpened = useRef(0);
  // The panels report the input that only they hold.
  const whySeen = useRef(new Set<string>());
  const unsent = useRef({ submission: NOTHING_UNSENT, exports: NOTHING_UNSENT, endorsements: NOTHING_UNSENT, endorsementLoad: NOTHING_UNSENT, synthetic: NOTHING_UNSENT, specification: NOTHING_UNSENT, tables: NOTHING_UNSENT, personal: NOTHING_UNSENT });
  const reportUnsent = useMemo(() => {
    const report = (name: keyof typeof unsent.current) => (has: boolean, count?: number) => {
      unsent.current[name] = { has, count };
    };
    return { submission: report("submission"), exports: report("exports"), endorsements: report("endorsements"), endorsementLoad: report("endorsementLoad"), synthetic: report("synthetic"), specification: report("specification"), tables: report("tables"), personal: report("personal") };
  }, []);
  const unsentText = (): string | undefined => {
    const { submission, exports, endorsements, synthetic, specification, tables, personal } = unsent.current;
    return submission.has ? CHAT_UNSENT_TEXT.submission : exports.has || endorsements.has ? CHAT_UNSENT_TEXT.exports : synthetic.has ? CHAT_UNSENT_TEXT.synthetic : specification.has ? CHAT_UNSENT_TEXT.specification : tables.has ? CHAT_UNSENT_TEXT.tables : personal.has ? CHAT_UNSENT_TEXT.personal : undefined;
  };
  // A draft of the open base, also in a read-only session, where it has no Confirm. Or the proposal that shows, such as one
  // that Assist cannot apply. The proposal of an open and a proposal with a run are finished.
  const openDraft = () => {
    const isDraft = (item: (typeof loop.proposals)[number]) => item.proposal.id !== item.scheme?.openId && !confirmer.runs.has(item.proposal.id);
    return loop.proposals.filter(({ proposal: { id } }) => edit.isCurrent(id)).at(-1) ?? (shown && isDraft(shown) ? shown : undefined);
  };
  // The status proposal that waits for the person, from the chat or from the status picker.
  function statusOpen(): number | undefined {
    const id = statusChange.openProposal();
    return id === undefined || confirmer.runs.has(id) ? undefined : loop.proposals.find(({ proposal }) => proposal.id === id)?.number;
  }
  // The draft that a new request of the chat replaces. A proposal with a finished run is not open, also when its save failed. A
  // scheme edit does not replace a status proposal.
  const chatDraft = (): number | undefined => {
    const open = openDraft();
    return open && !statusChange.isStatusProposal(open.proposal.id) && confirmer.runs.get(open.proposal.id)?.kind !== "finished" ? open.number : undefined;
  };
  // What became of each proposal of the chat.
  const chatProposals = (): ChatProposal[] => {
    const open = [chatDraft(), statusOpen()];
    const stateOf = ({ number, proposal: { id, change } }: (typeof loop.proposals)[number]): ChatProposal["state"] => {
      const run = confirmer.runs.get(id);
      if (run?.kind !== "finished") return open.includes(number) || run ? "open" : "closed";
      return stateAfterRun(change.steps, run.run.result.steps);
    };
    return loop.proposals.filter(({ fromChat }) => fromChat !== undefined).map((item) => ({ number: item.number, state: stateOf(item) }));
  };
  const chatBlock = (): string | undefined => {
    if (scheme.openingChoice()) return CHAT_OPEN_TEXT.opening;
    if (importOff || buildHeld || requests.busy || caseRequest.busy || resume.continuing || ingestRuns || exportReads) return CHAT_OPEN_TEXT.running;
    if (scheme.openCount() !== chatOpened.current) return CHAT_OPEN_TEXT.byHand;
    if (buildOpen) return CHAT_OPEN_TEXT.build;
    if (importJob.state.status !== "empty") return CHAT_OPEN_TEXT.bundle;
    const held = unsentText();
    if (held) return held;
    if (generator.state.status === "ready" && generator.state.run !== null) return CHAT_OPEN_TEXT.answerSets;
    if (cases.openCase) return CHAT_OPEN_TEXT.openCase;
    if (ingest.state.kind !== "empty") return ingest.state.submission === null ? CHAT_OPEN_TEXT.form : CHAT_OPEN_TEXT.submission;
    if (subjectSchemeId !== undefined && endorsementLoader.stateFor(subjectSchemeId).status !== "idle") return CHAT_OPEN_TEXT.endorsements;
    const waits = openDraft();
    return waits && CHAT_OPEN_TEXT.proposal(waits.number);
  };
  // The turn asks at the moment of a call, so it reads the last render.
  const chatBlockNow = useRef(chatBlock);
  chatBlockNow.current = chatBlock;
  // Slice 13 Task 15. A write stops each tool. Other work stops a tool that changes the view, and so does a panel that loses its
  // content when it closes. A proposal, the open case, and a submission stay in memory.
  const chatWriting = bulkCheck.running ? BULK_TEXT.chat : confirmer.running || importRun.running || endorsementWriter.running || resume.continuing ? CHAT_VIEW_TEXT.writing : undefined;
  const chatViewBlock = (): string | undefined => {
    if (chatWriting) return chatWriting;
    if (scheme.openingChoice() || cases.stateNow().kind === "reading" || importOff || buildHeld || requests.busy || caseRequest.busy) return CHAT_VIEW_TEXT.running;
    if (buildOpen) return CHAT_VIEW_TEXT.build;
    if (importJob.state.status !== "empty") return CHAT_VIEW_TEXT.bundle;
    if (subjectSchemeId !== undefined && endorsementLoader.stateFor(subjectSchemeId).status !== "idle") return CHAT_VIEW_TEXT.endorsements;
    return unsentText();
  };
  const chatPage = useRef<ChatPage | undefined>(undefined);
  // The sources that the person shares with the chat (slice 13 Task 14). Each part is that of this moment.
  const sources = useSources(() => {
    const now = cases.stateNow();
    return {
      schemeId: (scheme.openChoice() ?? scheme.openingChoice())?.schemeId,
      caseId: now.kind === "open" ? now.openCase.caseId : now.kind === "reading" ? now.caseId : undefined,
      submissionId: ingest.submissionId(),
    };
  });
  // "Give feedback" and "Report a problem". A tool of the chat can open each one.
  const forms = useForms(() => chatSettings.dataNow() !== "real", {
    schemeId: subjectSchemeId,
    caseId: cases.state.kind === "reading" ? cases.state.caseId : cases.openCase?.caseId,
    caseShared: sources.now().case !== 0,
  });
  const submissionNow = (): SubmissionData | undefined => {
    const now = ingest.state;
    if (now.kind === "empty" || now.submission === null || ingest.submissionId() === undefined) return undefined;
    const mapping = now.kind === "ready" ? now.review?.mapping : undefined;
    return { submission: now.submission, stage: now.kind, mapping, review: (mapping && ingest.review) ?? undefined, decisions: ingest.reviewRows.map(({ decision }) => decision) };
  };
  const caseOfChat = (): Pick<ChatState, "openCase" | "openingCase"> => {
    const now = cases.stateNow();
    return now.kind === "open" ? { openCase: now.openCase } : now.kind === "reading" ? { openingCase: now.caseId } : {};
  };
  // The personal data of the open case, for "Hide personal data". The person can write a name of it, also when the chat cannot
  // read the case.
  const caseNow = cases.openCase;
  const setOfCase = scheme.openedSet?.schemeId === caseNow?.record.schemeId ? (scheme.openedSet?.set ?? undefined) : undefined;
  // The scheme of the case opens after the case, so its question set comes later.
  const waitsForSet = caseSchemeSet(caseNow?.record.schemeId, scheme.subject, scheme.status, scheme.openedSet).kind === "wait";
  const readingCase = cases.state.kind === "reading" ? cases.state.caseId : undefined;
  const knownNow = useCallback((): KnownCase | undefined => {
    if (readingCase !== undefined) return { caseId: readingCase, state: "reading", values: [] };
    if (!caseNow) return undefined;
    const { caseId, client, answers } = caseNow;
    const { name, firstname, surname, detail } = client.kind === "read" ? client : { name: null, firstname: null, surname: null, detail: null };
    // A record with no client id has no client to read. Without the question set, code does not know which answers are an address,
    // a name, or a date of birth.
    const isRead = setOfCase !== undefined && answers.ok && (detail !== null || (client.kind === "not-read" && client.clientId === null));
    return { caseId, state: isRead ? "read" : waitsForSet ? "reading" : "not-read", values: knownValues({ client: detail ?? { name, firstname, surname }, answers: answers.ok ? answers.answers : [], set: setOfCase }) };
  }, [readingCase, caseNow, setOfCase, waitsForSet]);
  // The answers of the ingest form, for the same reason. A new form with no submission holds nothing before it is ready. A clean copy
  // has no answers yet. The person can use the chat while they make it, if no request held the submission.
  const { state: form, submissionId: formId, answerLists } = ingest;
  const knownForm = useCallback((): KnownForm | undefined => {
    if (form.kind === "empty") return undefined;
    const id = formId();
    if (form.kind === "cleaning") return { id, state: "cleaning", values: () => [] };
    if (form.kind === "ready") {
      const { loaded } = form;
      return { id, state: "read", form: loaded, answers: answerLists, values: () => answerLists.flatMap((answers) => knownValues({ answers, set: loaded.set })) };
    }
    return form.submission === null ? undefined : { id, state: form.kind === "failed" ? "not-read" : "reading", values: () => [] };
  }, [form, formId, answerLists]);
  const chat = useChat({
    session,
    fetch,
    onSessionEnded,
    loop,
    mode: chatSettings.mode,
    dataNow: chatSettings.dataNow,
    known: knownNow,
    knownForm,
    onStart: () => {
      chatOpened.current = scheme.openCount();
    },
    state: () => ({ environment, scheme: scheme.openChoice(), opening: scheme.openingChoice(), openBlocked: chatBlockNow.current(), viewBlocked: chatPage.current?.blocked(), writing: chatPage.current?.writing, draft: chatPage.current?.draft, openStatus: chatPage.current?.openStatus, openQuote: chatPage.current?.submission.quote?.waits, proposals: chatPage.current?.proposals, openId: scheme.openCount(), shares: sources.now(), ...caseOfChat(), submission: submissionNow() }),
    openScheme: async (choice, client, signal) => {
      // The person can start other work while the tool reads the scheme record.
      if (signal.aborted || chatBlockNow.current() !== undefined || sources.now().scheme === 0) return false;
      chatPage.current?.closeFind();
      return sources.byTool(async () => {
        const opening = scheme.open(choice, client);
        const count = scheme.openCount();
        chatOpened.current = count;
        const cancel = () => {
          if (scheme.openCount() === count) scheme.cancelOpen();
        };
        signal.addEventListener("abort", cancel);
        const opened = await opening;
        signal.removeEventListener("abort", cancel);
        // The next call reads the state of the page, so let the page render the open scheme first.
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (opened === undefined) return false;
        return scheme.openChoice()?.version === choice.version ? true : "saved";
      });
    },
    viewsFor: (client, signal, isCurrent, used) => chatViews(() => chatPage.current as ChatPage, client, signal, isCurrent, used),
  });
  // Open a case for a tool of the chat. The sources take it as an open by a tool, so "Open case" stays off.
  async function openCaseByChat(caseId: number, client: ApiClient, signal: AbortSignal) {
    if (signal.aborted || chatBlockNow.current() !== undefined || cases.stateNow().kind === "reading") return undefined;
    closeFind();
    return sources.byTool(async () => {
      const cancel = () => {
        cases.close();
        if (scheme.openingChoice()) scheme.cancelOpen();
      };
      signal.addEventListener("abort", cancel);
      const result = await openCaseById(caseId, { quiet: true, client, byChat: true });
      signal.removeEventListener("abort", cancel);
      if (result === undefined || "stayed" in result) return undefined;
      if ("failed" in result) return result;
      chatOpened.current = scheme.openCount();
      // The open of its scheme shows a proposal, so the case takes the view again.
      loop.showCase();
      return result;
    });
  }
  // The quote of the page for the chat: counts only (slice 13 Task 17).
  const quoteWaits = quoteWrite.proposal !== null && !quoteWrite.confirmed && !quoteWrite.outdated;
  const quoteNow = (): ChatPage["submission"]["quote"] => {
    const now = ingest.state;
    if (now.kind === "empty") return undefined;
    const { openDecisions = 0, openFacts = 0, openRequestIssues = 0 } = ingest.quote ?? {};
    return { form: now.submission === null, stage: now.kind, openDecisions, openFacts, issues: openRequestIssues, check: ingest.check.kind, held: ingest.check.kind === "not-checked" && ingest.check.held, waits: quoteWaits, confirmed: quoteWrite.confirmed };
  };
  // Why no scheme edit can start now. The words of the person belong to the scheme that was open when the person sent them.
  const chatEditBlock = (): string | undefined => {
    if (scheme.openCount() !== chatOpened.current) return CHAT_EDIT_TEXT.byHand;
    if (!scheme.editBase) return EDIT_TEXT.setUnreadable;
    if (scheme.isRetired(scheme.editBase)) return SAVE_TEXT.reload;
    return edit.busy ? CHAT_EDIT_TEXT.busy : undefined;
  };
  const openCaseId = cases.openCase?.caseId;
  const composer = useComposerSender({
    viewKind: view.kind,
    scheme,
    rulesRead: rules.data !== undefined,
    statusProposal: shown !== undefined && statusChange.isStatusProposal(shown.proposal.id),
    buildOpen,
    chatNote: chatSettings.data === undefined ? DATA_CHOICE_NOTE : undefined,
    senders: { schemeEdit: async (text) => askLeaveTo({ to: "edit", text }), rules: requests.send, cases: caseRequest.send, ...(chatOn ? { chat: chat.send } : {}) },
    setDraft: loop.setDraft,
    say: loop.say,
  });
  // The sources panel has only what is open.
  const shares = sources.now();
  const sourceItems: SourceItem[] = [
    ...(scheme.openChoice() ?? scheme.openingChoice() ? [{ name: "scheme" as const, on: shares.scheme !== 0 }] : []),
    ...(cases.openCase ? [{ name: "case" as const, on: shares.case !== 0 }] : []),
    ...(submissionNow() ? [{ name: "submission" as const, on: shares.submission !== 0, off: chatSettings.data !== "real" }] : []),
  ];
  // "Give feedback" (slice 13 Task 23, first part). The comment stays in page memory only.
  const feedback: FeedbackControl = {
    ...forms.feedback,
    report: (at) =>
      feedbackReport({
        comment: forms.feedback.comment,
        environment,
        at,
        messages: loop.messages,
        scheme: scheme.subject,
        caseId: openCaseId,
        settings: chatSettings,
        sources: sourceItems.filter(({ on, off }) => on && !off).map(({ name }) => name),
      }),
  };
  // "Report a problem" (slice 13 Task 23). It reads the log at the moment of use, and needs no model.
  const report: ReportControl = {
    ...forms.report,
    report: (at, withConversation) =>
      problemReport({
        words: forms.report.words,
        environment,
        version: BUILD_VERSION,
        at,
        scheme: scheme.subject,
        log: sessionLog(session),
        conversation: withConversation ? conversationText(loop.messages) : undefined,
      }),
  };
  const newConversation = () => {
    chat.reset?.();
    forms.startAgain();
  };
  // The microphone of the composer (slice 13 Task 25). When the text goes to the chat, the audio has the rules of the chat: no
  // audio goes out before the data choice, and none with "Hide personal data" while the chat cannot hide the text. The recording
  // goes on when another scheme opens, because the chat can open one, and the draft stays too.
  const dictation = useDictation({
    session,
    fetch,
    value: loop.draft,
    onValue: loop.setDraft,
    names: () => namesForSpeech(scheme.openedSet?.schemeId === subjectSchemeId ? scheme.openedSet?.set : undefined),
    blocked: () => {
      if (!chatOn) return undefined;
      const data = chatSettings.dataNow();
      return data === undefined ? MICROPHONE_OFF : data === "hide" ? chat.whyNot() : undefined;
    },
  });
  // Before the data choice, the line shows only where the microphone can start.
  const asSpoken = chatSettings.data === "hide";
  // One microphone records at a time: this one, or the one of the note editor.
  const [noteRecords, setNoteRecords] = useState(false);
  const voice = { dictation, off: chatSettings.data === undefined ? MICROPHONE_OFF : noteRecords ? OTHER_MICROPHONE.note : undefined, asSpoken };
  const notedQuestion = notes.editing?.item.kind === "question" ? notes.editing.item.id : undefined;
  // The text of a note goes to SchemeServe and not to the chat, so the data choice does not hold the microphone. The line below
  // the box says that the audio goes to the model as spoken.
  const noteVoice = chatOn
    ? {
        asSpoken: chatSettings.data !== "real",
        off: dictation.phase === "off" ? undefined : OTHER_MICROPHONE.message,
        names: () => namesForSpeech(scheme.openedSet?.set, notedQuestion),
        onRecording: setNoteRecords,
      }
    : undefined;
  const composerBusy =
    edit.busy || requests.busy || caseRequest.busy || chat.busy || (subject !== undefined && scheme.status === "opening");

  const loadedCase = ruleTest.view.kind === "loaded" ? ruleTest.view : undefined;
  useRequestedRun({ pending: pendingRun, view: ruleTest.view, run: ruleTest.run, say: loop.say, data: rules.data, shown: view.kind === "rules" });
  // The import entry: only in a session that can write, and only while no scheme is open (artboard E07).
  // It is off while any run is in progress. With no scheme, the open status stays "opening", so compareOff is no guide.
  const canImport = !readOnly;
  const onImport =
    canImport && !scheme.subject
      ? () => {
          if (importOff) return;
          closeFind();
          loop.showImport();
        }
      : undefined;
  // "Build from a source" (slice 11 Task 7) has the rule of the import entry. The build writes nothing. The build of a
  // specification makes model calls (Task 22).
  const onBuild =
    canImport && !scheme.subject
      ? () => {
          if (importOff) return;
          closeFind();
          if (loop.showBuild()) setBuildOpen(true);
        }
      : undefined;
  // The built bundle goes to the import panel, which checks it as it checks a loaded bundle. There is no other path to a
  // write (slice 11 Task 15).
  const buildActions: BuildHandOver = {
    environment,
    ids: builtIds,
    off: importOff,
    schemeOf: (bundleId) => {
      const map = importRun.mapFor(bundleId, environment);
      const made = map && entryOf(map, mappingKey("scheme", bundleId));
      return made?.how === "created" ? { id: made.targetId, name: made.name } : undefined;
    },
    onImport: ({ files, manifest }) => {
      // The build view gives the bundle some time after the click. When the person left the view in that time, the bundle is
      // dropped, so that it does not replace a bundle that the person loaded since.
      if (importOff || !buildShown || !loop.showImport()) return;
      importJob.loadBuilt(files, manifest.bundleId);
    },
    ...(importShown ? { onStale: importJob.dropBuilt } : {}),
  };
  // Each fact of this render, for the other rules of src/jobs/off.ts.
  const offFacts: OffFacts = {
    ...schemeFacts,
    readOnly,
    composerBusy,
    submissionRuns: ingestRuns,
    submissionOpen: ingest.state.kind !== "empty",
    exportReads,
    noteSaving: notes.isSaving,
    bulkChecking: bulkCheck.running,
  };
  // "Start" in the subject bar (slice 7 Task 16). It clears the subject, the open case, and the proposal column, so the
  // start cards show again. The proposals of the session stay. It shows while any of the three is open. It is off as
  // "Import a bundle" is, and also while a request in words, a submission run, or an export read is in progress.
  const startOff = isStartOff(offFacts);
  // "Load endorsements" (slice 11 Task 3): an open scheme, in a session that can write. It shows, but is off, while any run or
  // a bundle export read is in progress, because the load reads through the queue of the export.
  const endorsementLoadOff = isEndorsementLoadOff(offFacts);
  const endorsementEntry = endorsementLoadEntry({ readOnly, schemeOpen: scheme.subject !== undefined, busy: endorsementLoadOff });
  const onLoadEndorsements =
    endorsementEntry === "hidden"
      ? undefined
      : () => {
          if (endorsementLoadOff) return;
          closeFind();
          loop.showEndorsementLoad();
        };
  const onSubmission =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          loop.showIngest();
        }
      : undefined;
  const onExport =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          loop.showExport();
        }
      : undefined;
  const onSynthetic =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          loop.showSynthetic();
        }
      : undefined;
  const onSpecification =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          loop.showSpecification();
        }
      : undefined;
  const onTables =
    compareSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          loop.showTables();
        }
      : undefined;
  // The person uses these controls through the question. A tool of the chat uses the functions above, because the chat never
  // closes a panel with work in it.
  const showPanel: Record<PanelName, (() => void) | undefined> = {
    compare: onCompare,
    ingest: onSubmission,
    export: onExport,
    synthetic: onSynthetic,
    specification: onSpecification,
    tables: onTables,
    "endorsement-load": onLoadEndorsements,
    import: onImport,
    build: onBuild,
  };
  const askPanel = (panel: PanelName) => showPanel[panel] && (() => askLeaveTo({ to: "panel", panel }));
  // What a tool of the chat can use at the moment of its call: the hooks and the controls of the last render.
  chatPage.current = {
    environment,
    writing: chatWriting,
    blocked: chatViewBlock,
    draft: chatDraft(),
    proposals: chatProposals(),
    editBlocked: chatEditBlock,
    edit: edit.sendFromChat,
    openStatus: statusOpen(),
    statusRefusal: (status, openCase) => statusRefusal(session, status, openCase),
    pickStatus: readOnly
      ? CHAT_VIEW_TEXT.noStatus
      : (status, pick) => {
          const job = caseJobs.open();
          let made: StatusProposed | undefined;
          pickStatus(status, undefined, { ...pick, job, shown: (number, ready, warnings) => (made = { proposal: number, warnings, blocked: !ready }) });
          if (!made) caseJobs.end(job, "not-confirmed");
          return made;
        },
    submission: {
      map: quoteWrite.confirmed || quoteWrite.running ? CHAT_VIEW_TEXT.quoteRuns : ingest.mapOffer === undefined ? INGEST_TEXT.mapNothing : (ingest.mapOffer.off ?? (() => ingest.mapOpen(true))),
      startForm: () => ingest.startForm(true),
      quote: quoteNow(),
    },
    scheme: subjectRef,
    openCase: cases.openCase,
    view: view.kind,
    rules,
    requests,
    ruleTest,
    versions,
    caseList,
    showFind: (tab) => {
      closeFind();
      setFindTab(tab);
      return loop.showFind();
    },
    // The search over the page, for a tool of the chat. The person picks the result.
    findFor: (text, client) => {
      openFind("open", true);
      return find.start(text, "open", client);
    },
    closeFind: () => {
      if (finding?.byChat) closeFind();
    },
    showCompare,
    openCaseById: openCaseByChat,
    forms: forms.byTool,
    notes: notes.view,
    canSaveNotes: !readOnly,
    panels: {
      export: onExport ?? CHAT_VIEW_TEXT.needsScheme,
      "answer-sets": onSynthetic ?? CHAT_VIEW_TEXT.needsScheme,
      specification: onSpecification ?? CHAT_VIEW_TEXT.needsScheme,
      tables: onTables ?? CHAT_VIEW_TEXT.needsScheme,
      submission: onSubmission ?? CHAT_VIEW_TEXT.needsScheme,
      endorsements: onLoadEndorsements ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.needsScheme),
      import: onImport ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.noScheme),
      build: onBuild ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.noScheme),
      case: cases.openCase ? () => loop.showCase() : CHAT_VIEW_TEXT.noCase,
    },
  };
  const startShown = scheme.subject !== undefined || cases.openCase !== undefined || view.kind !== "empty";
  const onStart = startShown
    ? () => {
        if (!startOff) askLeaveTo({ to: "start" });
      }
    : undefined;
  // The submission card is off while a run is in progress. With no scheme open the status stays "opening", so compareOff is no guide.
  const submissionOff = isSubmissionOff(offFacts);
  const goHome = useRef(onStart);
  goHome.current = onStart;
  const homeOff = startShown && startOff;
  useEffect(() => {
    onHome?.({ go: () => goHome.current?.(), ...(homeOff ? { off: START_BUSY } : {}) });
  }, [homeOff, onHome]);
  // The first page and the import with no bundle read nothing, so they have no Context (slice 19, F9).
  let context: ReactNode;
  let proposal: ReactNode = <EmptyProposal onRules={() => openFind("rules")} onSubmission={submissionOff ? undefined : findForSubmission} onImport={onImport} onBuild={onBuild} />;
  // Below 1000 the Context of these views collapses to its rail first. The proposals and the case keep Context
  // above the panel, as in artboards A12a and A12b.
  let contextRail: { sources: number; notRead: number } | undefined;
  const showContext = (sources: readonly Source[], notRead: readonly string[], inside?: { sourceId: string; content: ReactNode }) => {
    context = <ContextPart context={{ sources: [...sources], notRead: [...notRead] }} inside={inside} />;
    contextRail = { sources: sources.length, notRead: notRead.length };
  };
  if (view.kind === "running") {
    context = <NothingRead />;
    // An open or a read of the rules can start while the call of a scheme edit is open. Only a run at Act is the edit.
    proposal = <LoopProgress stage={view.stage} title={view.title} startedAt={view.startedAt} progress={view.stage === "Act" ? edit.progress : undefined} />;
  } else if (view.kind === "failed") {
    context = <ContextPart context={{ sources: view.sources, notRead: [] }} />;
    proposal = <LoopFailure stage={view.stage} issue={view.issue} readOnly={readOnly} />;
  } else if (view.kind === "compare" && scheme.subject && versions.schemeId === scheme.subject.schemeId) {
    // The compare view has no proposal. Context lists the two reads of the last compare.
    const compared = versions.state.status === "compared" ? versions.state.sources : [];
    showContext(compared, []);
    proposal = (
      <CompareVersions
        key={versions.schemeId}
        name={scheme.subject.name || `scheme ${scheme.subject.schemeId}`}
        list={versions.list}
        state={versions.state}
        picked={versions.picked}
        onCompare={(from, to) => void versions.compare(from, to)}
      />
    );
  } else if (view.kind === "case") {
    // The case view has no proposal, artboard C03. Context lists the record, the client, the history, the answers, and the
    // referrals of the open case.
    context = <CaseContext key="case" state={cases.state} questions={caseQuestions} />;
    proposal = (
      <CaseColumn
        state={cases.state}
        questions={caseQuestions}
        readOnly={readOnly}
        statusControl={
          <StatusPicker
            record={cases.openCase ? accessRecordOf(cases.openCase) : { status: null, referred: false, laterQuote: false }}
            accessGroup={session.identity.accessGroup}
            onPick={(target) => pickByPerson(target, (_number, id) => loop.select(id))}
            offReason={statusOffReason(offFacts)}
          />
        }
        onTestRules={caseSchemeRef ? () => void testRulesOnCase(caseSchemeRef) : undefined}
        onFindAnother={() => {
          // A run in progress keeps the proposal column. With no open scheme, there is no list of cases, so the search opens.
          if (confirmer.running) return;
          if (scheme.subject) loop.showFind();
          else openFind("open");
        }}
      />
    );
  } else if (view.kind === "find") {
    // The find panel has no proposal. Context lists the scheme and the page of case records that it read, with counts.
    const subjectId = scheme.subject?.schemeId;
    const schemeRead = [...loop.proposals]
      .reverse()
      .find((item) => item.scheme?.schemeId === subjectId)
      ?.sources.find((source) => source.id === "scheme")?.readAt;
    const findContext = {
      scheme: scheme.subject ? { schemeId: scheme.subject.schemeId, name: scheme.subject.name, readAt: schemeRead } : undefined,
      list: joinContext(caseListContext(caseList.state, environment), clientSearchContext(clientSearch.state, environment)),
      caseOpen: cases.openCase !== undefined,
    };
    context = <FindContext {...findContext} environment={environment} />;
    // A case record row needs the width. Below 1000 Context collapses to its rail, as for the rules view. Note "findpanel".
    contextRail = findContextCounts(findContext);
    proposal = (
      <FindCase
        scheme={scheme.subject ? { schemeId: scheme.subject.schemeId, name: scheme.subject.name } : undefined}
        sourcesRead={contextRail.sources}
        filters={caseList.filters}
        state={caseList.state}
        onFilter={caseList.setFilter}
        onClearFilters={caseList.clearFilters}
        onReadNext={caseList.readNext}
        datesReversed={caseList.datesReversed}
        onChangeScheme={scheme.subject ? () => openFind("open") : undefined}
        clients={clientSearch.state}
        onSearchClients={clientSearch.search}
        onPickClient={clientSearch.pick}
        tab={findTab}
        onTab={setFindTab}
        onOpenCase={(caseId) => {
          void openCaseById(caseId);
        }}
      />
    );
  } else if (view.kind === "ingest" && scheme.subject) {
    // The Renewable flag of the last open of the subject scheme (slice 5 Task 17). The open read the scheme record.
    const ingestSchemeId = scheme.subject.schemeId;
    const renewable =
      scheme.status === "opened" ? ([...loop.proposals].reverse().find((item) => item.scheme?.schemeId === ingestSchemeId)?.scheme?.renewable ?? null) : null;
    // The submission drop and the manual form, artboard S01. Phase 1 has no proposal. Context lists the submission by
    // its name and size, and the reads of the form by their counts.
    if (ingest.state.kind === "empty") showContext([], [TEXT.noSubmission]);
    else {
      showContext(ingest.sources, ingest.notRead);
      const submission = "submission" in ingest.state ? ingest.state.submission : null;
      const { takeEdits } = ingest;
      const submissionEdits: UseEdits | undefined = takeEdits && {
        use: ({ content }) => takeEdits(content as string),
        question: () => (isQuoteWritten(quoteWrite) ? undefined : dropQuestion("replace", { cleanCopy: ingest.cleanToLose(), ...(ingest.ownAnswers > 0 ? { submission: { form: false, answers: ingest.ownAnswers } } : {}) })),
      };
      // The submission stays open in its card, from the drop on. The review marks the selected quote (slice 5 Task 10).
      const inside = submission === null ? undefined : { sourceId: SUBMISSION_SOURCE_ID, content: <SubmissionSource text={submission.text} marks={ingest.review === null ? undefined : ingest.marks} file={submission} edits={submissionEdits} /> };
      context = <ContextPart context={{ sources: ingest.sources, notRead: ingest.notRead }} inside={inside} />;
    }
    proposal = (
      <IngestColumn
        ingest={ingest}
        schemeName={scheme.subject.name || `scheme ${scheme.subject.schemeId}`}
        environment={environment}
        quote={quoteWrite}
        adjustment={adjustmentOffer(cases.openCase, scheme.subject.schemeId)}
        renewal={renewalOffer(cases.openCase, scheme.subject.schemeId, renewable)}
        caseId={cases.openCase?.caseId}
        onOpenCase={(caseId) => void openCaseById(caseId, { focus: true })}
        onUnsent={reportUnsent.submission}
        score={ingestScore.score && <IngestScore score={ingestScore.score} />}
        clean={ingest.state.kind === "cleaning" && <CleanSubmission key={ingest.state.startNumber} submission={ingest.state.submission} session={session} fetch={fetch} onSessionEnded={onSessionEnded} onUnsent={reportUnsent.submission} onUse={ingest.mapClean} onWork={ingest.onCleanWork} />}
      />
    );
  } else if (view.kind === "export" && scheme.subject) {
    // The export panel has no proposal. Context lists the reads of the last export of this scheme.
    const exportSubject = scheme.subject;
    const exportState = exporter.stateFor(exportSubject.schemeId);
    if (exportState.status === "ready") showContext(exportState.plan.sources, [EXPORT_RESULT_TEXT.notRead]);
    else showContext([], [TEXT.notExported]);
    proposal = (
      <>
        {/* The View of a template reads its file with the session of this page. */}
        <SourceReaderProvider session={session} fetch={fetch} onSessionEnded={onSessionEnded}>
          <ExportPanel
            key={exportSubject.schemeId}
            name={exportSubject.name || `scheme ${exportSubject.schemeId}`}
            version={exportSubject.version}
            off={compareOff}
            settingsLimited={!isAdmSuperUser(session.identity.accessGroup)}
            {...exporter.ofScheme(exportSubject.schemeId)}
            onUnsent={reportUnsent.exports}
          />
        </SourceReaderProvider>
        {/* Slice 11 Task 2: the endorsement file of the open scheme. It only reads, so it shows on every environment. It reads
            through the queue of the bundle export, and Read is off while a bundle read runs. */}
        <EndorsementExport
          key={`endorsements-${exportSubject.schemeId}`}
          session={session}
          queue={exporter.queue}
          onSessionEnded={onSessionEnded}
          schemeId={exportSubject.schemeId}
          schemeName={exportSubject.name}
          off={isEndorsementExportOff(offFacts)}
          onUnsent={reportUnsent.endorsements}
        />
      </>
    );
  } else if (view.kind === "endorsement-load" && scheme.subject && endorsementEntry !== "hidden") {
    // The endorsement load has no proposal yet. Context lists the file and the reads of the scheme.
    const loadSubject = scheme.subject;
    const loadState = endorsementLoader.stateFor(loadSubject.schemeId);
    if (loadState.status === "ready") showContext(loadState.sources, []);
    else showContext([], [TEXT.noEndorsementFile]);
    proposal = (
      <EndorsementLoad
        key={loadSubject.schemeId}
        schemeName={loadSubject.name || `scheme ${loadSubject.schemeId}`}
        environment={environment}
        state={loadState}
        onLoad={(file) => void endorsementLoader.load(file, loadSubject.schemeId, environment)}
        onUnsent={reportUnsent.endorsementLoad}
        run={
          loadState.status === "ready"
            ? {
                state: endorsementWriter.stateFor(loadSubject.schemeId, loadState.loadId),
                off: endorsementLoadOff,
                onConfirm: (review) =>
                  void endorsementWriter.confirm({
                    schemeId: loadSubject.schemeId,
                    schemeName: loadSubject.name || `scheme ${loadSubject.schemeId}`,
                    environment,
                    accountId: session.identity.accountId,
                    loadId: loadState.loadId,
                    sources: loadState.sources,
                    review,
                    insurers: loadState.target.insurers,
                  }),
              }
            : undefined
        }
      />
    );
  } else if (view.kind === "synthetic" && scheme.subject) {
    showContext([], [TEXT.synthetic]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <GeneratorPanel key={schemeId} name={name || `scheme ${schemeId}`} version={version} environment={environment} generator={generator} check={{ ...bulkCheck, start: startCheck, off: bulkCheckOffReason(offFacts) }} onUnsent={reportUnsent.synthetic} presentation={(set) => <Presentation set={set} presentations={presentations} test={ingestScore.test} />} />;
  } else if (view.kind === "specification" && scheme.subject) {
    // Slice 13 Task 32. The key has the number of the open, so a new open drops the document and a read of the old scheme.
    showContext([], [TEXT.specification]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <SpecificationPanel key={`${scheme.openCount()} ${schemeId} ${version}`} session={session} fetch={fetch} onSessionEnded={onSessionEnded} scheme={{ schemeId, name, version }} off={specificationOff(offFacts)} onUnsent={reportUnsent.specification} />;
  } else if (view.kind === "tables" && scheme.subject) {
    // Slice 13 Task 46. The key is that of the specification, for the same reason.
    showContext([], [TEXT.tables]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <TablesPanel key={`${scheme.openCount()} ${schemeId} ${version}`} session={session} fetch={fetch} onSessionEnded={onSessionEnded} scheme={{ schemeId, name, version }} off={specificationOff(offFacts)} onUnsent={reportUnsent.tables} />;
  } else if (view.kind === "personal") {
    // Slice 13 Task 42: the panel holds the document and the list. Both go when the person leaves the view.
    showContext([], [TEXT.personal]);
    proposal = <FindPersonal session={session} fetch={fetch} onSessionEnded={onSessionEnded} onUnsent={reportUnsent.personal} />;
  } else if (view.kind === "usage") {
    // The usage page has no proposal. Its rows stay in the page, and go when the person leaves the view.
    showContext([], [TEXT.usage]);
    proposal = <UsagePage session={session} fetch={fetch} onSessionEnded={onSessionEnded} />;
  } else if (view.kind === "import" && canImport) {
    // The import panel has no proposal yet. Context lists the loaded bundle by its id and counts, and the reads of the
    // target after "Map to".
    const importState = importJob.state;
    const mapRead = importJob.mapping;
    if (importState.status === "checked") {
      const bundle = importSource(importState, environment);
      if (mapRead.status === "ready") showContext([bundle, ...mapRead.sources], mapRead.notRead);
      else showContext([bundle], [IMPORT_RESULT_TEXT.notRead]);
    }
    proposal = (
      <>
        {buildOpen && (
          <div className="build-back">
            <button type="button" className="small-button" disabled={importOff} onClick={askPanel("build")}>
              {BUILD_TEXT.back}
            </button>
            <span className="compare__note">{BUILD_TEXT.backNote}</span>
            {importJob.isStale && <p role="alert">{BUILD_TEXT.staleBundle}</p>}
          </div>
        )}
        <SourceReaderProvider session={session} fetch={fetch} onSessionEnded={onSessionEnded}>
          <ImportPanel
            {...importJob}
            onClose={() => {
              if (!importOff) importJob.onClose();
            }}
            closeOff={importOff}
            onWork={reportImport}
          />
        </SourceReaderProvider>
      </>
    );
  } else if (view.kind === "build" && canImport) {
    // The build view reads no environment. Context has the specification and the reference scheme (BU3 of slice 19).
    if (buildContext === undefined) showContext([], [BUILD_TEXT.notRead]);
    else showContext(specSources(buildContext, environment), specNotRead(buildContext), { sourceId: SPEC_SOURCE_ID, content: <SpecInContext context={buildContext} /> });
    // The build panel is outside this chain, so that it stays while the import panel shows.
    proposal = null;
  } else if (view.kind === "rules" && rules.data) {
    // The rules view takes the proposal column when no proposal is selected. Context lists its sources only.
    // A case that the rule test read comes first, as in artboard R06.
    const sources = loadedCase ? [loadedCase.source, ...rules.data.sources] : rules.data.sources;
    const notRead = [...(loadedCase?.notRead ?? []), ...rules.data.notRead, ...RULES_VIEW_NOT_READ];
    showContext(sources, notRead, answersReadInside(loadedCase, rules.data.questionTexts));
    const data = rules.data;
    // Act: code runs the test in the browser. The conversation gets one line made by code, with counts only.
    // An answer to a question or Change answer gives a change of the choices, and the test runs again at once.
    const runTest = (change?: Partial<TestChoices>) => {
      const result = ruleTest.run(data, change);
      if (result) loop.say("assist", testReply(result));
    };
    const test = (
      <RuleTest
        data={rules.data}
        view={ruleTest.view}
        onRead={(text) => void ruleTest.readCase(text)}
        onChoose={ruleTest.choose}
        onRun={runTest}
        onOpenScheme={(schemeId, name) => askLeaveTo({ to: "scheme-rules", schemeId, name })}
      />
    );
    proposal = (
      <NotesScope schemeId={rules.data.scheme.schemeId}>
        <RulesColumn data={rules.data} test={test} testCaseId={loadedCase?.caseId} action={requests.action} onActionDone={requests.actionDone} incompleteImports={incomplete} />
      </NotesScope>
    );
  } else if (shown && statusChange.isStatusProposal(shown.proposal.id)) {
    // A status proposal, artboards C04 and C05. Context is the open case. After a run it shows the case read again.
    // The counts of the consequences block replace the status warnings of part 2 only. ProposalView validates the
    // proposal again before it shows. The steps, before, and after stay as the pick built them.
    const proposalId = shown.proposal.id;
    const consequencesView = consequences.viewFor(proposalId);
    const checkInput = statusChange.checkInput(proposalId);
    const counts = consequencesView?.kind === "ready" ? consequencesView.consequences.counts : null;
    const shownProposal = checkInput ? withConsequenceChecks(shown.proposal, checkInput, counts) : shown.proposal;
    context = <CaseContext key={proposalId} state={cases.state} questions={caseQuestions} proposalOpen />;
    // A later pick, or a new read of the case, blocks Confirm with its reason.
    const blockReason = statusChange.blockReason(proposalId);
    const statusDetail = statusChange.details.get(proposalId);
    const changeNotes = statusNotes(shownProposal.action.checks ?? [], consequencesView);
    // Only the Confirm button runs the step. The step function is made when the person presses it.
    const onConfirm = () => {
      if (statusChange.blockReason(proposalId)) return;
      const runs = statusChange.stepRuns(proposalId);
      if (!runs) return;
      void confirmer.confirm(shownProposal, runs, () => true).then((run) => {
        if (run) statusChange.afterRun(proposalId, run);
      });
    };
    proposal = (
      <ProposalView
        proposal={shownProposal}
        number={shown.number}
        session={items}
        onSelect={select}
        readOnly={readOnly}
        onConfirm={onConfirm}
        progress={confirmer.runs.get(proposalId)}
        waitReason={statusConfirmOffReason({ ...offFacts, outdated: blockReason })}
        sourceCount={caseLoad(cases.state, caseQuestions)}
        signOff={confirmer.signOffs.get(proposalId)}
        landed={statusDetail?.result.kind === "held" ? statusDetail.result.landed : undefined}
        changeNotes={{ count: changeNotes.length, view: <StatusNotes notes={changeNotes} /> }}
        resultDetail={statusDetail ? <StatusResult detail={statusDetail} /> : undefined}
        consequences={
          consequencesView ? (
            <ConsequencesBlock
              key={proposalId}
              view={consequencesView}
              onAnswer={(field, value) => consequences.answer(proposalId, field, value)}
              onChangeAnswer={(field) => consequences.changeAnswer(proposalId, field)}
            />
          ) : undefined
        }
        fromChat={shown.fromChat}
        confirmText={
          <>
            {STATUS_TEXT.confirmLead} <EnvTag environment={shownProposal.environment} />
            {confirmTail(shownProposal.environment)}
          </>
        }
      />
    );
  } else if (shown) {
    // After the last save of a request, the read of the Saved set again is the last read, so the time and the counts of
    // the scheme row come from the same read (plan Task 8 of slice 2a).
    const readAfterSave = edit.savedReads.get(shown.proposal.id);
    const shownSources = readAfterSave ? [...shown.sources, readAfterSave] : shown.sources;
    // The key gives each proposal its own open state, so a page open on one proposal is not open on the next.
    context = (
      <ContextPart
        key={shown.proposal.id}
        context={{ sources: shownSources, notRead: shown.proposal.context.notRead }}
        scheme={schemeSource}
        notes={shown.contextNotes}
      />
    );
    // The include choices live in useLoop, so they stay when the person selects another proposal and comes back.
    const shownProposal = shown.proposal;
    const proposalId = shownProposal.id;
    const leftOut = loop.leftOut.get(proposalId);
    // Only the Confirm button runs the steps. The step functions are made when the person selects it.
    const onConfirm = edit.canConfirm(proposalId)
      ? () => {
          const included = (n: number) => {
            const step = shownProposal.change.steps.find((item) => item.n === n);
            return step === undefined || isStepIncluded(step, leftOut, shown.plain);
          };
          const runs = edit.stepRuns(proposalId, included);
          if (!runs) return;
          // After the run, the next change of the request shows, or the conversation says why it does not.
          // A publish step that the change requires runs whatever the include control holds.
          void confirmer.confirm(shownProposal, runs.steps, (step) => isStepIncluded(step, leftOut, shown.plain), runs.cleanup).then((run) => {
            if (!run) return;
            const publishN = shownProposal.change.steps.find((step) => step.operation === "question-set.publish")?.n;
            countPublish(shown.scheme?.schemeId, run.result.steps.find((step) => step.n === publishN)?.state);
            void edit.afterRun(proposalId, run);
            if (movesNotes) void notes.reload();
          });
        }
      : undefined;
    const movesNotes = shownProposal.change.steps.some((step) => step.operation === "notes.move");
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
    const { view: notesView } = notes;
    const changed = isSaved && notesView?.load.kind === "ready" && !notesView.load.noRows && notesView.schemeId === shown.scheme?.schemeId ? edit.changedItem(proposalId) : undefined;
    // The read-back rows name a field by its path. The set of the proposal gives each page title and question text.
    const labelSet = questionSet;
    const fieldLabel = labelSet ? (field: string) => readBackFieldLabel(field, labelSet) : undefined;
    const shownScheme = shown.scheme;
    const onLoadAgain =
      shownScheme && !loadedAgain.has(proposalId)
        ? () => askLeaveTo({ to: "read-again", scheme: shownScheme, version: "saved", loaded: proposalId })
        : undefined;
    // After a publish with an unknown outcome, the person can read the Published set. It is a read, and writes nothing.
    const onReadPublished = shownScheme ? () => askLeaveTo({ to: "read-again", scheme: shownScheme, version: "published" }) : undefined;
    // "Get quote" after a good Publish (slice 13 Task 47). The form uses the open scheme, so the button shows only for it.
    const quoteOffReason = getQuoteOffReason(offFacts);
    const getQuote: GetQuote | undefined =
      shownScheme && shownScheme.schemeId === scheme.subject?.schemeId
        ? {
            off: quoteOffReason !== undefined,
            offReason: quoteOffReason,
            open: () => {
              if (quoteOffReason !== undefined) return;
              closeFind();
              if (!loop.showIngest()) return;
              // The button goes away, so the focus goes to the title of the form.
              focusHeading.current = true;
              ingest.startForm();
            },
          }
        : undefined;
    proposal = (
      <ProposalView
        // The old note of a new question is a warning for the person. It is not a part of the proposal that Confirm runs.
        proposal={withIssues(shownProposal, noteWarnings)}
        sourceCount={shownSources.length}
        signOff={confirmer.signOffs.get(proposalId)}
        number={shown.number}
        session={items}
        onSelect={select}
        readOnly={readOnly}
        getQuote={getQuote}
        leftOut={leftOut}
        onInclude={(n, included) => loop.setIncluded(proposalId, n, included)}
        onConfirm={onConfirm}
        progress={confirmer.runs.get(proposalId)}
        onLoadAgain={onLoadAgain}
        onReadPublished={onReadPublished}
        waitReason={waitReason}
        plain={shown.plain}
        fromChat={shown.fromChat}
        coverage={shown.coverage}
        // After its save passes the read-back, the proposal shows its own change as saved.
        planned={shown.planned && edit.savedSets.has(proposalId) ? markCurrentSaved(shown.planned) : shown.planned}
        fieldLabel={fieldLabel}
        resultDetail={
          notesView && changed ? (
            <WhyChange proposalId={proposalId} seen={whySeen.current} onOpen={() => notesView.open(changed.item, plainText(changed.name))} />
          ) : undefined
        }
        needed={noteDecision && !noteDecision.isDecided && !ran ? <DecisionNeeded /> : undefined}
        consequences={noteDecision && <NoteDecision {...noteDecision} locked={confirmer.runs.has(proposalId)} onDecide={(leave) => edit.decideNotes(proposalId, leave)} />}
      />
    );
  }

  // The write of the open scheme that did not finish. It hides while a Confirm run goes, because the run records its steps.
  const continueWrite = (leavesNotes: boolean) => {
    const isPublished = (plan: StoredWritePlan | undefined) => plan?.steps.some(({ operation, state }) => operation === "question-set.publish" && state === "done");
    void resume.continueRun(leavesNotes).then((plan) => {
      const step = plan?.steps.find(({ operation }) => operation === "question-set.publish");
      countPublish(plan?.schemeId, step?.included && !isPublished(resumeEntry?.plan) ? step.state : undefined);
      const notesStep = plan?.steps.find(({ operation }) => operation === "notes.move");
      if (notesStep) void notes.reload();
      if (plan && writeFinished(plan)) loop.say("assist", notesStep?.included === false ? WRITE_RESUME_TEXT.finishedNoNotes : WRITE_RESUME_TEXT.finished);
    });
  };
  const resumePanel =
    resumeEntry && !confirmer.running ? (
      <WriteResume
        entry={resumeEntry}
        messages={resume.messages}
        continuing={resume.continuing}
        off={isResumeOff(offFacts)}
        onContinue={() => continueWrite(false)}
        onLeaveNotes={() => continueWrite(true)}
        onDismiss={resume.dismiss}
      />
    ) : null;

  // A pick asks first when it drops work. The search stays open for that question, so "Stay" goes back to the result.
  const pickFound = (leave: Leave) => askLeaveTo(leave, () => (findPicked.current = true));
  const findDialog = finding ? (
    <FindDialog
      id={FIND_ID}
      find={find}
      purpose={finding.purpose}
      openSchemeId={scheme.subject?.schemeId}
      casesOff={showCaseOff || findKeepsPanel}
      onScheme={(choice) => pickFound({ to: "open", choice, purpose: finding.purpose })}
      onCase={(found, kind) => pickFound({ to: "found", found, kind })}
      onListCases={scheme.subject && finding.purpose === "open" ? () => pickFound({ to: "cases" }) : undefined}
      onClose={closeFind}
    />
  ) : null;

  // A change starts from the Saved set only. So a place that needs it has a button that opens the Saved version.
  const openSaved: OpenSaved | undefined = scheme.subject?.version === "published" ? { open: () => askLeaveTo({ to: "version", version: "saved" }), off: versionOffReason(offFacts) } : undefined;
  return (
    <>
      {/* The chat says here when a reply starts and ends. The text of the reply is not live. */}
      {chatOn && (
        <p className="visually-hidden" role="status" data-testid="chat-status">
          {chat.status}
        </p>
      )}
      <SubjectBar
        current={view.kind}
        subject={scheme.subject}
        subjectFailed={scheme.status === "failed"}
        openCase={cases.openCase ? { caseId: cases.openCase.caseId, caseRecordId: cases.openCase.record.caseRecordId } : undefined}
        onShowCase={() => {
          // As for the find panel, a run in progress keeps the proposal column.
          if (!showCaseOff) askLeaveTo({ to: "case" });
        }}
        showCaseOff={showCaseOff}
        onVersion={(version) => {
          if (version !== scheme.subject?.version || scheme.status === "failed") askLeaveTo({ to: "version", version });
        }}
        versionsOff={versionOffReason(offFacts)}
        onCompare={askPanel("compare")}
        compareOff={compareOff}
        onSubmission={askPanel("ingest")}
        onExport={askPanel("export")}
        onSynthetic={askPanel("synthetic")}
        onSpecification={askPanel("specification")}
        onTables={askPanel("tables")}
        onLoadEndorsements={askPanel("endorsement-load")}
        loadEndorsementsOff={endorsementEntry === "off"}
        onImport={askPanel("import")}
        importOff={importOff}
        onStart={onStart}
        startOff={startOff}
        findOff={isFindOff(offFacts)}
        onPersonal={() => askLeaveTo({ to: "personal" })}
        personalOff={usageOff}
        onUsage={onUsage}
        usageOff={usageOff}
        finding={finding !== undefined}
        onFinding={(open) => (open ? openFind("open") : closeFind())}
        findButton={findButton}
      />
      <LeaveBox leaving={leaving} onNoOpener={() => focusTitle(headingInView())} />
      <NotesProvider value={notes.view}>
        <FindLayer button={findButton} picked={findPicked} dialog={findDialog}>
          <OpenSavedContext.Provider value={openSaved}>
            <Workspace
              width={width}
              storage={storage}
              conversation={
                <Conversation environment={environment} messages={loop.messages} chat={chatOn} working={caseRequest.busy ? caseJobs.progress : requests.busy ? requests.progress : undefined} />
              }
              composer={<Composer voice={chatOn ? voice : undefined} draft={loop.draft} busy={composerBusy} onDraft={loop.setDraft} onSend={composer.onSend} note={composer.note} chat={chatOn ? { ...chat, reset: chat.reset && newConversation, offerOff: chatSettings.data === undefined, settings: { ...chatSettings, asks: (next) => (next === "real" && ingest.cleanToLose() ? CLEAN_TEXT.asks : undefined), onAgreed: ingest.dropClean }, sources: { items: sourceItems, set: sources.set, shareAll: sources.shareAll }, feedback, report } : undefined} />}
              lastReply={lastReply}
              messageCount={1 + loop.messages.length}
              context={context === undefined ? undefined : (
                // Task 9af: a source card of Context reads its content with the session of this page, on demand.
                <SourceReaderProvider session={session} fetch={fetch} onSessionEnded={onSessionEnded}>
                  <RulesControlProvider value={rulesControl}>{context}</RulesControlProvider>
                </SourceReaderProvider>
              )}
              contextRail={contextRail}
              viewKey={loop.view.kind === "proposal" ? `proposal:${loop.view.id}` : loop.view.kind}
              proposal={
                <div ref={panel}>
                  {notes.editing && (
                    <NoteEditor key={notes.editing.key} notes={notes} editing={notes.editing} session={session} fetch={fetch} author={userName} voice={noteVoice} writing={chatWriting ?? (notesHeld ? MOVE_NOTES_TEXT.finishFirst : undefined)} />
                  )}
                  {resumePanel}
                  <NotesFilePanel files={notesFiles} />
                  {buildOpen && canImport && (
                    <div hidden={!buildShown}>
                      <BuildPanel isKept={isBuildKept} handOver={buildActions} jobs={buildJobs} onSessionEnded={onSessionEnded} shown={buildShown} onActivity={setActivity} onContext={setBuildContext} />
                    </div>
                  )}
                  {proposal}
                </div>
              }
            />
          </OpenSavedContext.Provider>
        </FindLayer>
      </NotesProvider>
    </>
  );
}
