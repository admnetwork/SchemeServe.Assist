import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { notesWait } from "../domain/change/write-plan-store";
import { SUBMISSION_SOURCE_ID } from "../domain/ingest/submission";
import type { Source } from "../domain/proposal";
import { SPEC_SOURCE_ID, specNotRead, specSources } from "../jobs/build/spec-context";
import { caseLoad } from "../jobs/case/case-view";
import { findContextCounts } from "../jobs/case/find-view";
import { confirmTail, STATUS_TEXT } from "../jobs/case/status-step";
import { useClientSearch } from "../jobs/case/useClientSearch";
import { accessRecordOf } from "../jobs/case/useStatusChange";
import { EXPORT_RESULT_TEXT } from "../jobs/export/words";
import { useFind } from "../jobs/find/useFind";
import { IMPORT_RESULT_TEXT, importSource } from "../jobs/import/words";
import { type ImportWork } from "../jobs/leave";
import { MOVE_NOTES_TEXT } from "../jobs/notes/move-notes";
import { useRequestedRun } from "../jobs/rules/useRequestedRun";
import { RULES_VIEW_NOT_READ } from "../jobs/rules/useRules";
import { readBackFieldLabel } from "../jobs/scheme/plain-read-back";
import { markCurrentSaved } from "../jobs/scheme/planned-changes";
import { useOpenScheme } from "../jobs/scheme/useOpenScheme";
import { adjustmentOffer } from "../jobs/submission/adjustment-offer";
import { CLEAN_TEXT } from "../jobs/submission/clean-rule";
import { renewalOffer } from "../jobs/submission/renewal-offer";
import { editConfirm } from "../jobs/workspace/confirm-edit";
import { statusConfirm } from "../jobs/workspace/confirm-status";
import { writeContinuer } from "../jobs/workspace/continue-write";
import { findReads } from "../jobs/workspace/find-reads";
import { getQuoteAction } from "../jobs/workspace/get-quote";
import { leaveActions } from "../jobs/workspace/leave-actions";
import type { Leave, PanelName } from "../jobs/workspace/leave-to";
import { caseOpener } from "../jobs/workspace/open-case-by-id";
import { isSuperUser } from "../jobs/workspace/page";
import { chatOffReason } from "../jobs/off";
import { pageOff } from "../jobs/workspace/page-off";
import { panelOpeners } from "../jobs/workspace/panel-openers";
import { submissionEdits } from "../jobs/workspace/submission-edits";
import { useBuildWork } from "../jobs/workspace/useBuildWork";
import { useCaseOfScheme } from "../jobs/workspace/useCaseOfScheme";
import { useCaseRequests } from "../jobs/workspace/useCaseRequests";
import { useCaseWork } from "../jobs/workspace/useCaseWork";
import { endorsementRun, useEndorsementEnd, useEndorsements } from "../jobs/workspace/useEndorsements";
import { useFinding } from "../jobs/workspace/useFinding";
import { useLeaveDoor, useNoteSaveEnds, useSignOutAsks, type AskLeaveRef } from "../jobs/workspace/useLeaveDoor";
import { useNotesScheme } from "../jobs/workspace/useNotesScheme";
import { useRulesControl } from "../jobs/workspace/useRulesControl";
import { useRunState } from "../jobs/workspace/useRunState";
import { useSchemeWork } from "../jobs/workspace/useSchemeWork";
import { useSubmissionWork } from "../jobs/workspace/useSubmissionWork";
import { useHistoryReport, useHomeReport, useSessionItems, type SessionHistory } from "../jobs/workspace/useTopBar";
import { useTransfers } from "../jobs/workspace/useTransfers";
import { useUnsentInput } from "../jobs/workspace/useUnsentInput";
import { workInProgress } from "../jobs/workspace/work-now";
import { CompareVersions } from "./CompareVersions";
import { Composer } from "./Composer";
import { ContextPart } from "./ContextPart";
import { Conversation } from "./Conversation";
import { chatGreetingText, greetingText, NothingRead } from "./EmptyPanels";
import { EnvTag } from "./EnvTag";
import { LoopFailure, LoopProgress, ProposalView, type GetQuote } from "./Proposal";
import { QuestionSetTree } from "./QuestionSetTree";
import { EmptyProposal } from "./StartingPoints";
import { FIND_ID, START_BUSY, SubjectBar } from "./SubjectBar";
import { Workspace, type PanelStorage } from "./Workspace";
import { WriteResume } from "./WriteResume";
import { BUILD_TEXT, BuildPanel } from "./build/BuildPanel";
import { EndorsementExport } from "./build/EndorsementExport";
import { EndorsementLoad } from "./build/EndorsementLoad";
import { SpecInContext } from "./build/SpecText";
import { ExportPanel } from "./bundle/ExportPanel";
import { ImportPanel } from "./bundle/ImportPanel";
import { CaseColumn, CaseContext } from "./case/CaseContext";
import { ConsequencesBlock } from "./case/Consequences";
import { FindCase, FindContext } from "./case/FindCase";
import { StatusNotes } from "./case/StatusNotes";
import { StatusPicker } from "./case/StatusPicker";
import { StatusResult } from "./case/StatusResult";
import { dockLine } from "./chat/chat-reply";
import { useChatSettings } from "./chat/chat-settings";
import { usePageChat } from "./chat/usePageChat";
import { FindDialog } from "./find/FindDialog";
import { FindLayer } from "./find/FindLayer";
import { IngestColumn } from "./ingest/IngestColumn";
import { SubmissionSource } from "./ingest/SubmissionSource";
import { DecisionNeeded, NoteDecision } from "./notes/NoteDecision";
import { NoteEditor } from "./notes/NoteEditor";
import { NotesProvider, NotesScope } from "./notes/NoteMarks";
import { NotesFilePanel, useNotesFiles } from "./notes/NotesFilePanel";
import { WhyChange } from "./notes/WhyChange";
import { useNoteWarnings, withIssues } from "./notes/useNoteWarnings";
import { useNotes } from "./notes/useNotes";
import { OpenSavedContext, type OpenSaved } from "./open-saved";
import { LeaveBox } from "./parts/LeaveBox";
import { RulesControlProvider, SourceReaderProvider } from "./parts/source-reader";
import { plainText } from "./plain-text";
import { CleanSubmission } from "./privacy/CleanSubmission";
import { FindPersonal } from "./privacy/FindPersonal";
import { answersReadInside } from "./rules/AnswersRead";
import { RuleTest } from "./rules/RuleTest";
import { RulesColumn } from "./rules/RulesColumn";
import { SpecificationPanel } from "./scheme-doc/SpecificationPanel";
import { TablesPanel } from "./scheme-doc/TablesPanel";
import { GeneratorPanel } from "./synthetic/GeneratorPanel";
import { IngestScore } from "./synthetic/IngestScore";
import { Presentation } from "./synthetic/Presentation";
import { useAnswerSets, useIngestTest } from "./synthetic/useAnswerSets";
import { UsagePage } from "./usage/UsagePage";
import { useComposerSender } from "./useComposerSender";
import { useHeadingFocus } from "./useHeadingFocus";
import { useLoop } from "./useLoop";
import { usePageVoice } from "./voice/usePageVoice";

export type { SessionHistory } from "../jobs/workspace/useTopBar";

export type LoopWorkspaceProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives the page a function that asks before go drops work in progress, such as a sign-out (slice 19 Task 24).
  askLeave?: AskLeaveRef;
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

// The subject bar and the workspace of this session. This file has the layout, the words, and which view shows. The hooks of
// src/jobs/workspace connect the jobs. The chat, the notes, the microphones, and the made-up answer sets are not split yet, so
// their hooks are in src/ui (slice 19 Tasks 21 and 22). The order of the hooks is the order of their effects, so keep it.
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

export function LoopWorkspace({ session, fetch, onSessionEnded, askLeave, onHistory, onHome, width, storage, chat: chatOn = false, userName }: LoopWorkspaceProps) {
  const { environment, readOnly, accountId, userId } = session.identity;
  const loop = useLoop({ session });
  const { view } = loop;
  const page = { session, fetch, onSessionEnded, loop };
  const scheme = useOpenScheme(page);
  const { subject } = scheme;
  const openSchemeId = subject?.schemeId;
  const finder = useFinding();
  const { finding, openFind, closeFind, findTab, setFindTab } = finder;
  const door = useLeaveDoor();
  const { leaving } = door;
  const { unsent, reportUnsent } = useUnsentInput();
  const { panel, heading, focusNow, focusIfAsked } = useHeadingFocus();
  const notesFiles = useNotesFiles();
  const schemeWork = useSchemeWork({ ...page, scheme, storage, userName, onNotesFile: notesFiles.add, closeFind });
  const { mapStorage, resume, edit, rules, versions, stepRunner } = schemeWork;
  const answerSets = useAnswerSets({ ...page, scheme, stepRunner, closeFind });
  const { generator, bulkCheck, confirmer } = answerSets;
  // The proposals whose Load again the person used. Part 4 then hides it.
  const [loadedAgain, setLoadedAgain] = useState<ReadonlySet<string>>(() => new Set());
  // The proposals whose "why" note the person saw.
  const whySeen = useRef(new Set<string>());
  const caseWork = useCaseWork({ ...page, scheme, rules, confirmer, door });
  const { cases, caseQuestions, ruleTest, requests, caseJobs, statusChange, consequences, caseList, caseSchemeRef, subjectRef } = caseWork;
  const chatSettings = useChatSettings(mapStorage, `${environment}/${accountId}/${userId}`);
  const { countPublish, ingest, quoteWrite } = useSubmissionWork({ ...page, schemeId: openSchemeId, dataChoice: chatOn ? chatSettings : undefined, confirmer, resuming: resume.continuing, userName });
  const { exporter, importJob, importRun, incomplete } = useTransfers({ ...page, confirmer, storage: mapStorage, rulesScheme: rules.data?.scheme });
  const build = useBuildWork({ session, fetch, loop, importJob });
  const { buildOpen, buildShown, buildContext } = build;
  // The import panel reports the choices that only it holds.
  const importWork = useRef<ImportWork>();
  const reportImport = useCallback((work: ImportWork | undefined) => void (importWork.current = work), []);
  const endorsements = useEndorsements({ ...page, confirmer, queue: exporter.queue, storage: mapStorage, schemeId: openSchemeId });
  const run = useRunState({
    view: view.kind,
    schemeStatus: scheme.status,
    editBusy: edit.busy,
    confirmer,
    stepRunner,
    importRun,
    endorsements,
    resuming: resume.continuing,
    submissionRuns: ingest.state.kind === "loading" || ingest.state.kind === "mapping" || ingest.retrying.size > 0,
    exportReads: openSchemeId !== undefined && exporter.stateFor(openSchemeId).status === "reading",
    build,
    door,
  });
  const { importOff, buildHeld, usageOff, showCaseOff, compareOff } = run;
  useEndorsementEnd(endorsements, view.kind === "endorsement-load");
  // The Client name tab of the find panel. The client names and the search text stay in its React state.
  const clientSearch = useClientSearch({ session, fetch, onSessionEnded });
  const find = useFind({ session, fetch, onSessionEnded });
  const findButton = useRef<HTMLButtonElement>(null);
  const findPicked = useRef(false);
  const { openCaseById, openFound } = caseOpener({ loop, scheme, readOnly, cases, openCaseAsking: caseWork.openCaseAsking, heading });
  useCaseOfScheme(openSchemeId, cases);
  const caseRequest = useCaseRequests({ session, loop, openSchemeId, caseWork, openCaseById, clientSearch, setFindTab, closeFind });
  const ingestScore = useIngestTest({ ingest, environment, generator: generator.state, isBusy: run.scoreTestOff, loop, closeFind, askFocus: heading.ask });

  const replies = loop.messages.filter((message) => message.speaker === "assist");
  const lastMessage = replies.length > 0 ? replies[replies.length - 1] : undefined;
  const firstText = chatOn ? chatGreetingText(environment) : greetingText(environment);
  // A chat reply shows in the dock after its end only. See chat-reply.ts.
  const lastReply = typeof lastMessage?.chat === "object" ? dockLine(lastMessage.chat) : (lastMessage?.text ?? firstText);
  const items = useSessionItems(loop.proposals);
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

  const notes = useNotes({ session, fetch, scheme: useNotesScheme(scheme, rules.data) });
  const resumeEntry = resume.entry;
  const notesHeld = resumeEntry !== undefined && notesWait(resumeEntry.plan);
  useSignOutAsks(askLeave, door);
  useNoteSaveEnds(notes.isSaving, door);
  const noteWarnings = useNoteWarnings(notes, shown?.proposal, shownSchemeId, edit.newQuestions);
  const rulesControl = useRulesControl(view.kind === "rules" ? undefined : subjectRef, run.rulesOff, door);

  // A pick in History or in the "This session" strip moves focus to the heading of its proposal, after the panel
  // shows it.
  const loopSelect = loop.select;
  const askFocus = heading.ask;
  const select = useCallback(
    (id: string) => {
      askFocus();
      loopSelect(id);
    },
    [askFocus, loopSelect],
  );
  useHistoryReport({ items, shownId: shown?.proposal.id, buildHeld, select, door, onHistory });
  useEffect(focusIfAsked);

  const { showPanel, endorsementEntry, findForSubmission, findAnotherCase } = panelOpeners({ loop, confirming: confirmer.running, openSchemeId, readOnly, off: run, startCompare: versions.start, openFind, closeFind, onBuildOpen: () => build.setBuildOpen(true) });
  // Slice 13 Task 10: the chat.
  const pageChat = usePageChat({
    ...page,
    scheme,
    settings: chatSettings,
    run,
    confirmer,
    checkRuns: answerSets.chatOff,
    caseWork,
    caseRequest,
    schemeWork,
    edit,
    importJob,
    endorsements,
    ingest,
    quoteWrite,
    buildOpen,
    hasAnswerSets: answerSets.hasRun,
    unsent,
    proposals: loop.proposals,
    shown,
    notes,
    find,
    finding: finder,
    openCaseById,
    showPanel,
  });
  const { chat, sources } = pageChat;
  const messageBox = useRef<HTMLTextAreaElement>(null);
  const offerOff = chatSettings.data === undefined;
  const { voice, noteVoice } = usePageVoice({ session, fetch, loop, scheme, chatOn, settings: chatSettings, whyNot: chat.whyNot, notedQuestion: notes.editing?.item.kind === "question" ? notes.editing.item.id : undefined });
  const composerBusy =
    edit.busy || requests.busy || caseRequest.busy || chat.busy || (subject !== undefined && scheme.status === "opening");

  const loadedCase = ruleTest.view.kind === "loaded" ? ruleTest.view : undefined;
  useRequestedRun({ pending: caseWork.pendingRun, view: ruleTest.view, run: ruleTest.run, say: loop.say, data: rules.data, shown: view.kind === "rules" });
  const offFacts = { ...run.facts, readOnly, composerBusy, submissionOpen: ingest.state.kind !== "empty", noteSaving: notes.isSaving, bulkChecking: bulkCheck.running };
  const off = pageOff(offFacts);
  const askLeaveTo = leaveActions({
    door,
    loop,
    scheme,
    workNow: () =>
      workInProgress({
        unsent: unsent.current,
        build,
        importWork: importWork.current,
        areChoicesKept: importJob.areChoicesKept,
        readOnly,
        proposals: loop.proposals,
        isCurrent: edit.isCurrent,
        runs: confirmer.runs,
        answerSets: answerSets.setCount,
        ingest,
        quoteWrite,
        endorsements,
        openSchemeId,
        noteEditor: notes.hold.current,
        canLoseNotes: notesFiles.canLose,
        draft: loop.draft,
        hasOwnWords: pageChat.hasOwnWords,
        writes: run.writes,
      }),
    off: { ...run, startOff: off.startOff },
    closeFind,
    setFindTab,
    closeCase: cases.close,
    openFound,
    select,
    showPanel,
    openRules: rules.open,
    onLoadedAgain: (id) => setLoadedAgain((current) => new Set(current).add(id)),
    sendEdit: edit.send,
  });
  const askPanel = (name: PanelName) => showPanel[name] && (() => askLeaveTo({ to: "panel", panel: name }));
  const composer = useComposerSender({
    viewKind: view.kind,
    scheme,
    rulesRead: rules.data !== undefined,
    statusProposal: shown !== undefined && statusChange.isStatusProposal(shown.proposal.id),
    buildOpen,
    chatNote: chatOffReason(chatSettings),
    senders: { schemeEdit: async (text) => askLeaveTo({ to: "edit", text }), rules: requests.send, cases: caseRequest.send, ...(chatOn ? { chat: chat.send } : {}) },
    setDraft: loop.setDraft,
    say: loop.say,
  });
  // "Start" clears the subject, the open case, and the proposal column, so the start cards show again. The proposals of the
  // session stay. It shows while any of the three is open.
  const startShown = subject !== undefined || cases.openCase !== undefined || view.kind !== "empty";
  const onStart = startShown
    ? () => {
        if (!off.startOff) askLeaveTo({ to: "start" });
      }
    : undefined;
  useHomeReport(onHome, onStart, startShown && off.startOff ? START_BUSY : undefined);

  // The first page and the import with no bundle read nothing, so they have no Context (slice 19, F9).
  let context: ReactNode;
  let proposal: ReactNode = <EmptyProposal onRules={() => openFind("rules")} onSubmission={off.submissionOff ? undefined : findForSubmission} onImport={showPanel.import} onBuild={showPanel.build} />;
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
            onPick={(target) => caseWork.pickByPerson(target, (_number, id) => loop.select(id))}
            offReason={off.statusReason}
          />
        }
        onTestRules={caseSchemeRef ? () => void caseWork.testRulesOnCase(caseSchemeRef) : undefined}
        onFindAnother={findAnotherCase}
      />
    );
  } else if (view.kind === "find") {
    // The find panel has no proposal. Context lists the scheme and the page of case records that it read, with counts.
    const findContext = findReads(scheme, loop.proposals, caseWork, clientSearch, environment);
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
    // The submission drop and the manual form, artboard S01. Phase 1 has no proposal. Context lists the submission by
    // its name and size, and the reads of the form by their counts.
    if (ingest.state.kind === "empty") showContext([], [TEXT.noSubmission]);
    else {
      showContext(ingest.sources, ingest.notRead);
      const submission = "submission" in ingest.state ? ingest.state.submission : null;
      // The submission stays open in its card, from the drop on. The review marks the selected quote (slice 5 Task 10).
      const inside = submission === null ? undefined : { sourceId: SUBMISSION_SOURCE_ID, content: <SubmissionSource text={submission.text} marks={ingest.review === null ? undefined : ingest.marks} file={submission} edits={submissionEdits(ingest, quoteWrite)} /> };
      context = <ContextPart context={{ sources: ingest.sources, notRead: ingest.notRead }} inside={inside} />;
    }
    proposal = (
      <IngestColumn
        ingest={ingest}
        schemeName={scheme.subject.name || `scheme ${scheme.subject.schemeId}`}
        environment={environment}
        quote={quoteWrite}
        adjustment={adjustmentOffer(cases.openCase, scheme.subject.schemeId)}
        renewal={renewalOffer(cases.openCase, scheme.subject.schemeId, subjectRef?.renewable ?? null)}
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
            settingsLimited={!isSuperUser(session)}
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
          off={off.endorsementExportOff}
          onUnsent={reportUnsent.endorsements}
        />
      </>
    );
  } else if (view.kind === "endorsement-load" && scheme.subject && endorsementEntry !== "hidden") {
    // The endorsement load has no proposal yet. Context lists the file and the reads of the scheme.
    const loadSubject = scheme.subject;
    const loadState = endorsements.loader.stateFor(loadSubject.schemeId);
    const loadName = loadSubject.name || `scheme ${loadSubject.schemeId}`;
    if (loadState.status === "ready") showContext(loadState.sources, []);
    else showContext([], [TEXT.noEndorsementFile]);
    proposal = (
      <EndorsementLoad
        key={loadSubject.schemeId}
        schemeName={loadName}
        environment={environment}
        state={loadState}
        onLoad={(file) => void endorsements.loader.load(file, loadSubject.schemeId, environment)}
        onUnsent={reportUnsent.endorsementLoad}
        run={endorsementRun(endorsements, session, loadSubject.schemeId, loadName, run.endorsementLoadOff)}
      />
    );
  } else if (view.kind === "synthetic" && scheme.subject) {
    showContext([], [TEXT.synthetic]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <GeneratorPanel key={schemeId} name={name || `scheme ${schemeId}`} version={version} environment={environment} generator={generator} check={{ ...bulkCheck, start: answerSets.startCheck, off: off.bulkCheckReason }} onUnsent={reportUnsent.synthetic} presentation={(set) => <Presentation set={set} presentations={answerSets.presentations} test={ingestScore.test} />} />;
  } else if (view.kind === "specification" && scheme.subject) {
    // Slice 13 Task 32. The key has the number of the open, so a new open drops the document and a read of the old scheme.
    showContext([], [TEXT.specification]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <SpecificationPanel key={`${scheme.openCount()} ${schemeId} ${version}`} session={session} fetch={fetch} onSessionEnded={onSessionEnded} scheme={{ schemeId, name, version }} off={off.specification} onUnsent={reportUnsent.specification} />;
  } else if (view.kind === "tables" && scheme.subject) {
    // Slice 13 Task 46. The key is that of the specification, for the same reason.
    showContext([], [TEXT.tables]);
    const { schemeId, name, version } = scheme.subject;
    proposal = <TablesPanel key={`${scheme.openCount()} ${schemeId} ${version}`} session={session} fetch={fetch} onSessionEnded={onSessionEnded} scheme={{ schemeId, name, version }} off={off.specification} onUnsent={reportUnsent.tables} />;
  } else if (view.kind === "personal") {
    // Slice 13 Task 42: the panel holds the document and the list. Both go when the person leaves the view.
    showContext([], [TEXT.personal]);
    proposal = <FindPersonal session={session} fetch={fetch} onSessionEnded={onSessionEnded} onUnsent={reportUnsent.personal} />;
  } else if (view.kind === "usage") {
    // The usage page has no proposal. Its rows stay in the page, and go when the person leaves the view.
    showContext([], [TEXT.usage]);
    proposal = <UsagePage session={session} fetch={fetch} onSessionEnded={onSessionEnded} />;
  } else if (view.kind === "import" && !readOnly) {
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
  } else if (view.kind === "build" && !readOnly) {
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
    const test = (
      <RuleTest
        data={rules.data}
        view={ruleTest.view}
        onRead={(text) => void ruleTest.readCase(text)}
        onChoose={ruleTest.choose}
        onRun={(change) => caseWork.runRuleTest(data, change)}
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
    const proposalId = shown.proposal.id;
    const { proposal: shownProposal, consequencesView, detail: statusDetail, changeNotes, onConfirm, waitReason } = statusConfirm({ shown, caseWork, confirmer, offFacts });
    context = <CaseContext key={proposalId} state={cases.state} questions={caseQuestions} proposalOpen />;
    proposal = (
      <ProposalView
        proposal={shownProposal}
        number={shown.number}
        session={items}
        onSelect={select}
        readOnly={readOnly}
        onConfirm={onConfirm}
        progress={confirmer.runs.get(proposalId)}
        waitReason={waitReason}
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
    const shownProposal = shown.proposal;
    const proposalId = shownProposal.id;
    const { leftOut, onConfirm, noteDecision, waitReason, progress, changed } = editConfirm({ shown, loop, edit, confirmer, countPublish, notes, notesHeld, offFacts });
    const { view: notesView } = notes;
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
    const getQuote: GetQuote | undefined = shownScheme && shownScheme.schemeId === openSchemeId ? getQuoteAction({ loop, ingest, offFacts, closeFind, askFocus: heading.ask }) : undefined;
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
        progress={progress}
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
        needed={noteDecision && !noteDecision.isDecided && !progress ? <DecisionNeeded /> : undefined}
        consequences={noteDecision && <NoteDecision {...noteDecision} locked={confirmer.runs.has(proposalId)} onDecide={(leave) => edit.decideNotes(proposalId, leave)} />}
      />
    );
  }

  // The write of the open scheme that did not finish. It hides while a Confirm run goes, because the run records its steps.
  const continueWrite = writeContinuer({ resume, countPublish, reloadNotes: notes.reload, say: loop.say });
  const resumePanel =
    resumeEntry && !confirmer.running ? (
      <WriteResume
        entry={resumeEntry}
        messages={resume.messages}
        continuing={resume.continuing}
        off={off.resumeOff}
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
      casesOff={showCaseOff || run.findKeepsPanel}
      onScheme={(choice) => pickFound({ to: "open", choice, purpose: finding.purpose })}
      onCase={(found, kind) => pickFound({ to: "found", found, kind })}
      onListCases={scheme.subject && finding.purpose === "open" ? () => pickFound({ to: "cases" }) : undefined}
      onClose={closeFind}
    />
  ) : null;

  // A change starts from the Saved set only. So a place that needs it has a button that opens the Saved version.
  const openSaved: OpenSaved | undefined = scheme.subject?.version === "published" ? { open: () => askLeaveTo({ to: "version", version: "saved" }), off: off.versionReason } : undefined;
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
        versionsOff={off.versionReason}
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
        startOff={off.startOff}
        findOff={off.findOff}
        onPersonal={() => askLeaveTo({ to: "personal" })}
        personalOff={usageOff}
        onUsage={isSuperUser(session) ? () => askLeaveTo({ to: "usage" }) : undefined}
        usageOff={usageOff}
        finding={finding !== undefined}
        onFinding={(open) => (open ? openFind("open") : closeFind())}
        findButton={findButton}
      />
      <LeaveBox leaving={leaving} onNoOpener={focusNow} />
      <NotesProvider value={notes.view}>
        <FindLayer button={findButton} picked={findPicked} dialog={findDialog}>
          <OpenSavedContext.Provider value={openSaved}>
            <Workspace
              width={width}
              storage={storage}
              conversation={
                <Conversation environment={environment} messages={loop.messages} chat={chatOn} working={caseRequest.busy ? caseJobs.progress : requests.busy ? requests.progress : undefined} offer={chatOn && chat.offer ? { ...chat.offer, isOff: composerBusy || offerOff, input: messageBox } : undefined} />
              }
              composer={<Composer box={messageBox} voice={voice} draft={loop.draft} busy={composerBusy} onDraft={loop.setDraft} onSend={composer.onSend} note={composer.note} chat={chatOn ? { ...chat, reset: chat.reset && pageChat.newConversation, offerOff, settings: { ...chatSettings, asks: (next) => (next === "real" && ingest.cleanToLose() ? CLEAN_TEXT.asks : undefined), onAgreed: ingest.dropClean }, sources: { items: pageChat.sourceItems, set: sources.set, shareAll: sources.shareAll }, feedback: pageChat.feedback, report: pageChat.report } : undefined} />}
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
                    <NoteEditor key={notes.editing.key} notes={notes} editing={notes.editing} session={session} fetch={fetch} author={userName} voice={noteVoice} writing={pageChat.writing ?? (notesHeld ? MOVE_NOTES_TEXT.finishFirst : undefined)} />
                  )}
                  {resumePanel}
                  <NotesFilePanel files={notesFiles} onEmpty={focusNow} />
                  {buildOpen && !readOnly && (
                    <div hidden={!buildShown}>
                      <BuildPanel isKept={build.isBuildKept} handOver={build.handOverActions(importOff)} jobs={build.buildJobs} onSessionEnded={onSessionEnded} shown={buildShown} onActivity={build.setActivity} onContext={build.setBuildContext} />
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
