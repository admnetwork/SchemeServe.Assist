import { useRef } from "react";
import type { ApiClient } from "../../client/api";
import { sessionLog } from "../../client/session-log";
import type { ChatState, StatusProposed, SubmissionData } from "../../domain/chat/tool";
import { problemReport } from "../../domain/session-log/report";
import { statusRefusal } from "../../jobs/case/useStatusChange";
import type { Find } from "../../jobs/find/useFind";
import { INGEST_TEXT } from "../../jobs/submission/submission-state";
import type { CaseOpener } from "../../jobs/workspace/open-case-by-id";
import type { Page } from "../../jobs/workspace/page";
import type { CaseWork } from "../../jobs/workspace/useCaseWork";
import type { PanelName } from "../../jobs/workspace/leave-to";
import type { useFinding } from "../../jobs/workspace/useFinding";
import type { SchemeWork } from "../../jobs/workspace/useSchemeWork";
import type { SubmissionWork } from "../../jobs/workspace/useSubmissionWork";
import { BUILD_VERSION } from "../build-version";
import type { Notes } from "../notes/useNotes";
import type { ChatSettingsState } from "./chat-settings";
import { conversationText, feedbackReport } from "./feedback";
import type { FeedbackControl } from "./FeedbackPanel";
import { useKnownCase, useKnownForm } from "./known-now";
import { CHAT_VIEW_TEXT, pageBlocks, type BlockFacts } from "./page-blocks";
import type { ReportControl } from "./ReportPanel";
import type { SourceItem } from "./SourcesPanel";
import { chatViews, type ChatPage } from "./tool-handlers";
import { useChat } from "./useChat";
import { useForms } from "./useForms";
import { useSources } from "./useSources";

// The chat of the page, and its connection with the jobs (slice 13 Tasks 10 to 23). It opens a scheme with the open of this page,
// and never over work that the open drops. The chat is not split yet, so this hook is in src/ui (slice 19 Tasks 21 and 22).

type Options = Page &
  Omit<BlockFacts, "chatOpened" | "caseWork"> & {
    settings: ChatSettingsState;
    caseWork: CaseWork;
    schemeWork: SchemeWork;
    quoteWrite: SubmissionWork["quoteWrite"];
    notes: Notes;
    find: Find;
    finding: ReturnType<typeof useFinding>;
    openCaseById: CaseOpener["openCaseById"];
    showPanel: Readonly<Record<PanelName, (() => void) | undefined>>;
  };

export function usePageChat({ settings, caseWork, schemeWork, quoteWrite, notes, find, finding: { finding, openFind, closeFind, setFindTab }, openCaseById, showPanel, ...facts }: Options) {
  const { session, fetch, onSessionEnded, loop, scheme, ingest, edit } = facts;
  const { environment, readOnly } = session.identity;
  const { cases, caseJobs, statusOpen, pickStatus } = caseWork;
  const subjectSchemeId = scheme.subject?.schemeId;
  const chatOpened = useRef(0);
  const { chatDraft, chatProposals, openBlock, writing, viewBlock, editBlock } = pageBlocks({ ...facts, caseWork, chatOpened });
  // The turn asks at the moment of a call, so it reads the last render.
  const chatBlockNow = useRef(openBlock);
  chatBlockNow.current = openBlock;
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
  const forms = useForms(() => settings.dataNow() !== "real", {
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
  const known = useKnownCase(cases, scheme);
  const knownForm = useKnownForm(ingest);
  const chat = useChat({
    session,
    fetch,
    onSessionEnded,
    loop,
    mode: settings.mode,
    dataNow: settings.dataNow,
    known,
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
  // What a tool of the chat can use at the moment of its call: the hooks and the controls of the last render.
  chatPage.current = {
    environment,
    writing,
    blocked: viewBlock,
    draft: chatDraft(),
    proposals: chatProposals(),
    editBlocked: editBlock,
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
    scheme: caseWork.subjectRef,
    openCase: cases.openCase,
    view: loop.view.kind,
    rules: schemeWork.rules,
    requests: caseWork.requests,
    ruleTest: caseWork.ruleTest,
    versions: schemeWork.versions,
    caseList: caseWork.caseList,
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
    showCompare: loop.showCompare,
    openCaseById: openCaseByChat,
    forms: forms.byTool,
    notes: notes.view,
    canSaveNotes: !readOnly,
    panels: {
      export: showPanel.export ?? CHAT_VIEW_TEXT.needsScheme,
      "answer-sets": showPanel.synthetic ?? CHAT_VIEW_TEXT.needsScheme,
      specification: showPanel.specification ?? CHAT_VIEW_TEXT.needsScheme,
      tables: showPanel.tables ?? CHAT_VIEW_TEXT.needsScheme,
      submission: showPanel.ingest ?? CHAT_VIEW_TEXT.needsScheme,
      endorsements: showPanel["endorsement-load"] ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.needsScheme),
      import: showPanel.import ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.noScheme),
      build: showPanel.build ?? (readOnly ? CHAT_VIEW_TEXT.readOnly : CHAT_VIEW_TEXT.noScheme),
      case: cases.openCase ? () => loop.showCase() : CHAT_VIEW_TEXT.noCase,
    },
  };
  // The sources panel has only what is open.
  const shares = sources.now();
  const sourceItems: SourceItem[] = [
    ...(scheme.openChoice() ?? scheme.openingChoice() ? [{ name: "scheme" as const, on: shares.scheme !== 0 }] : []),
    ...(cases.openCase ? [{ name: "case" as const, on: shares.case !== 0 }] : []),
    ...(submissionNow() ? [{ name: "submission" as const, on: shares.submission !== 0, off: settings.data !== "real" }] : []),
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
        caseId: cases.openCase?.caseId,
        settings,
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
  return { chat, writing, hasOwnWords: forms.hasOwnWords, sources, sourceItems, feedback, report, newConversation };
}
