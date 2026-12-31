import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { EnvironmentName } from "../../domain/environments";
import { Banner } from "../parts/Banner";
import { removeSubmissionQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { formatTime } from "../parts/SourceRow";
import { LoopStrip, Part } from "../Proposal";
import { plural } from "../text";
import { ALL_QUESTIONS_TEXT, firstRowOf, titleOf, titleOfName } from "../../jobs/submission/question-list";
import { MAP_BUTTON } from "../../domain/chat/tools/ingest";
import { addValueOf } from "./AddLookupValue";
import { AllQuestions, type QuestionJump } from "./AllQuestions";
import { DecisionRow } from "./DecisionRow";
import { CHECK_ID, FactsReview, focusFactGroup, focusId, refusedNav, reviewDecisionId } from "./FactsReview";
import { SubmissionDrop } from "./SubmissionDrop";
import type { Ingest } from "../../jobs/submission/useIngest";
import type { QuestionRow } from "../../domain/ingest/all-questions";
import type { CheckState } from "../../jobs/submission/submission-state";
import { CLEAN_TEXT, unreadPagesText } from "../../jobs/submission/clean-rule";
import { MappingProgressView, MappingRunDetails, MappingRunNotes } from "./MappingRunView";
import { RUN_TEXT } from "../../jobs/submission/run-words";
import { UnreadPagesNote } from "./UnreadPagesNote";
import { WorkingLine } from "../parts/WorkingLine";
import { QuoteChange, QuoteResultPart } from "./QuoteProposal";
import { foldedAction } from "../../jobs/submission/result-view";
import { Chevron } from "../icons";
import { isQuoteWritten, type QuoteWrite } from "../../jobs/submission/useQuoteWrite";
import { caseTarget, offerView, type AdjustmentOffer } from "../../jobs/submission/adjustment-offer";
import { requestNote } from "../../domain/quote/quote-request";
import type { ReportUnsent } from "../useUnsent";
import { issueName, issueText, REQUEST_ISSUE_TEXT } from "../../jobs/submission/request-issue-words";
import { canRetry, decisionOf, decisionTargets, isOutdatedShown, mapOfferShown, refusedRows, submissionStages, submissionTitle, type DecisionTarget } from "../../jobs/submission/submission-status";
import { isMapOff, isSubmissionRemoveOff } from "../../jobs/off";
import { lookupOf } from "../../jobs/submission/facts-review";

// The proposal column of a submission, artboard S01 before the drop. After it: the progress of the model job, then the
// facts review (slice 5 Tasks 10 and 11), or the manual form (Tasks 3 and 4). With the check Valid, part 3 shows the new
// business proposal, and Confirm (Task 14). In a read-only session, part 3 says that nothing is written.

export const INGEST_COLUMN_TEXT = {
  title: "Quote from a submission: no proposal open",
  // A form with no submission, from "Get quote" (slice 13 Task 47).
  formTitle: "New quote: answer the required questions",
  removeForm: "Remove the form",
  reading: RUN_TEXT.reading,
  byHand: "Answer the required questions by hand",
  decisions: "Decisions",
  // The chat names this button (slice 13 Task 17).
  mapNow: MAP_BUTTON,
  // The check after a start by the chat.
  heldCheck: "The chat started this, so the check waits for you. Press the button to run it.",
  noRows: "Every required question in play has an answer.",
  checkTitle: "Validation check by the platform",
  checkNote: "The check is a POST. SchemeServe saves a copy of the request and the reply. It creates no quote.",
  checking: "Checking",
  notChecked: "Not checked",
  stale: "Stale",
  valid: "Valid",
  invalid: "Invalid",
  noneNamed:
    "SchemeServe named no question that Assist can show. A saved default of a table or multi-page row may have failed the check.",
  // R24: the platform does not read the first row of a table.
  rowNotChecked:
    "The platform does not read the first row of a table. It checks the columns below with no row, and refuses this quote. An answer in the first row does not correct this. It is a known fault of the platform (R24).",
  notCheckedList: "Table columns that the platform cannot check",
  tableCause: (table: string, count: number) => `The table ${table} is in the quote because of ${count === 1 ? "this answer" : "these answers"}:`,
  messageLabel: "Message from the platform",
  checkNow: "Check now",
  checkNowAnyway: "Check now anyway",
  checkAgain: "Check again",
  openDecisions: "The check runs by itself when you close the last one.",
  runsAgain: "The check runs again after each change.",
  noWrite: "Nothing is written here. A read-only session has no Confirm.",
  remove: "Remove the submission",
  showWork: "Show the facts, the decisions, and the check",
  hideWork: "Hide the facts, the decisions, and the check",
  // After a failed read of the scheme defaults by Run again (slice 5 Task 24).
  tryAgain: "Try again",
  // After a Publish of the scheme in this page (slice 13 Task 47).
  outdated: "A Publish of this scheme ran after Assist read its questions and defaults. Read them again before you confirm.",
  readAgain: "Read and check again",
  removedAnswers: (names: readonly string[]) => `The new question set does not have these questions, so Assist removed your answers: ${names.join(", ")}.`,
  removedAnswersLabel: "Removed answers",
  waiting: "The proposal shows here when the check is Valid.",
  // Only for a read-only session, which is the own login on live.
  liveCheck: "On live, Assist sends the check only. SchemeServe saves a copy of each check.",
} as const;

function RequestIssues({ ingest }: { ingest: Ingest }) {
  const { requestIssues, leftOut } = ingest;
  if (requestIssues.length === 0) return null;
  return (
    <>
      <h3 className="manual-form__heading">{REQUEST_ISSUE_TEXT.heading}</h3>
      <ul className="manual-form__rows">
        {requestIssues.map((issue) => {
          const name = issueName(issue);
          const done = leftOut.has(issue.key);
          return (
            <li key={issue.key}>
              <div role="group" aria-label={`Issue: ${name}`} className={done ? "fact-row fact-row--marked" : "fact-row"}>
                {done ? (
                  <>
                    <span className="fact-row__marked">{`${name}: ${REQUEST_ISSUE_TEXT.leftOut}`}</span>
                    <span aria-hidden="true">·</span>
                    <button type="button" className="check-status__link" onClick={() => ingest.undoLeaveOut(issue.key)}>
                      {REQUEST_ISSUE_TEXT.undo}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="proposal-part__text">{issueText(issue)}</p>
                    <button type="button" className="small-button" onClick={() => ingest.leaveOut(issue.key)}>
                      {REQUEST_ISSUE_TEXT.leaveOut}
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// The id of decision row n. The validation status links to it.
export const decisionId = reviewDecisionId;

function checkedText(at: string, answerCount: number): string {
  return `Checked at ${formatTime(at)} with ${plural(answerCount, "answer", "answers")}.`;
}

type CheckStatusProps = {
  check: CheckState;
  rows: readonly DecisionTarget[];
  pages: Ingest["questions"];
  // The questions that show the tables of notChecked.
  causes: Ingest["tableCauses"];
  // Opens a question in "All questions".
  onChange: (name: string) => void;
  onCheck: () => void;
};

function CheckStatus({ check, rows, pages, causes, onChange, onCheck }: CheckStatusProps) {
  const changeLink = (row: QuestionRow) => (
    <button type="button" className="check-status__link" onClick={() => onChange(row.name)}>
      {ALL_QUESTIONS_TEXT.changeOf(titleOf(row))}
    </button>
  );
  let className = "check-status";
  let body: ReactNode;
  let action: string | null = null;
  if (check.kind === "checking") {
    body = (
      <>
        {/* The check box is the live region, so the line adds none. */}
        <WorkingLine text={INGEST_COLUMN_TEXT.checking} live={false} className="check-status__title" />
        <p className="check-status__text">{`Sent ${plural(check.answerCount, "answer", "answers")}.`}</p>
      </>
    );
  } else if (check.kind === "valid") {
    className += " check-status--valid";
    body = (
      <>
        <p className="check-status__title">{INGEST_COLUMN_TEXT.valid}</p>
        <p className="check-status__text">{checkedText(check.at, check.answerCount)}</p>
      </>
    );
  } else if (check.kind === "invalid") {
    className += " check-status--invalid";
    const { questions, notChecked = [] } = check;
    body = (
      <>
        <p className="check-status__title">
          {questions.length === 0 ? INGEST_COLUMN_TEXT.invalid : `${INGEST_COLUMN_TEXT.invalid}: ${plural(questions.length, "question", "questions")}`}
        </p>
        <p className="check-status__text">{checkedText(check.at, check.answerCount)}</p>
        <p className="check-status__text">{INGEST_COLUMN_TEXT.runsAgain}</p>
        {questions.length === 0 && notChecked.length === 0 && <p className="check-status__text">{INGEST_COLUMN_TEXT.noneNamed}</p>}
        {questions.length > 0 && (
          <ul className="check-status__list" aria-label="Invalid questions">
            {questions.map((question) => {
              const n = decisionOf(rows, question.name);
              const text = titleOfName(pages, question.name);
              return (
                <li key={question.name}>
                  <div className="check-status__question">
                    {text !== null && text !== question.name && <span className="check-status__question-text">{text}</span>}
                    <code className="mono">{question.name}</code>
                    {n !== null && (
                      <button type="button" className="check-status__link" onClick={() => focusId(decisionId(n))}>
                        Go to D{n}
                      </button>
                    )}
                  </div>
                  <span className="check-status__label">{INGEST_COLUMN_TEXT.messageLabel}</span>
                  {/* Core's message, as plain text only. */}
                  <p className="check-status__message">{question.message}</p>
                </li>
              );
            })}
          </ul>
        )}
        {notChecked.length > 0 && (
          <>
            <p className="check-status__text">{INGEST_COLUMN_TEXT.rowNotChecked}</p>
            <ul className="check-status__list" aria-label={INGEST_COLUMN_TEXT.notCheckedList}>
              {notChecked.map((question) => {
                const cell = firstRowOf(pages, question.name);
                return (
                  <li key={question.name}>
                    <div className="check-status__question">
                      <code className="mono">{question.name}</code>
                      {cell !== undefined && changeLink(cell)}
                    </div>
                    <span className="check-status__label"> {INGEST_COLUMN_TEXT.messageLabel}</span>
                    <p className="check-status__message">{question.message}</p>
                  </li>
                );
              })}
            </ul>
            {causes.map((item) => (
              <Fragment key={item.table}>
                <p className="check-status__text">{INGEST_COLUMN_TEXT.tableCause(item.table, item.causes.length)}</p>
                <ul className="check-status__list" aria-label={INGEST_COLUMN_TEXT.tableCause(item.table, item.causes.length)}>
                  {item.causes.map((row) => (
                    <li key={row.name}>{changeLink(row)}</li>
                  ))}
                </ul>
              </Fragment>
            ))}
          </>
        )}
      </>
    );
  } else if (check.kind === "stale") {
    className += " check-status--stale";
    action = INGEST_COLUMN_TEXT.checkAgain;
    body = (
      <>
        <p className="check-status__title">{INGEST_COLUMN_TEXT.stale}</p>
        <p className="check-status__text">
          An answer changed after the check at {formatTime(check.at)}. The platform did not answer the check of the new answers.
        </p>
        {check.text !== null && <p className="check-status__text">{check.text}</p>}
      </>
    );
  } else {
    action = check.anyway ? INGEST_COLUMN_TEXT.checkNowAnyway : INGEST_COLUMN_TEXT.checkNow;
    body = (
      <>
        <p className="check-status__title">{INGEST_COLUMN_TEXT.notChecked}</p>
        {check.text !== null && <p className="check-status__text">{check.text}</p>}
        {check.held && <p className="check-status__text">{INGEST_COLUMN_TEXT.heldCheck}</p>}
        {check.anyway && (
          <>
            <p className="check-status__text">{`${plural(check.open, "decision", "decisions")} ${check.open === 1 ? "is" : "are"} open.`}</p>
            {!check.held && <p className="check-status__text">{INGEST_COLUMN_TEXT.openDecisions}</p>}
          </>
        )}
        {check.before !== null && <p className="check-status__text">The last check, at {formatTime(check.before)}, was before your changes.</p>}
      </>
    );
  }
  return (
    <div className="check-status-box">
      <h3 id={CHECK_ID} tabIndex={-1} className="manual-form__heading">
        {INGEST_COLUMN_TEXT.checkTitle}
      </h3>
      <div role="status" aria-label="Validation check" className={className}>
        {body}
      </div>
      <div className="check-status__actions">
        {action !== null && (
          <button type="button" className="small-button" onClick={onCheck}>
            {action}
          </button>
        )}
        <span className="check-status__label">{INGEST_COLUMN_TEXT.checkNote}</span>
      </div>
    </div>
  );
}

// The notes of a review and the data choice (slice 13 Task 44): what code could not put back, the answers that can hold a made-up
// value, the pages that went to no model, and why the review sends nothing more.
function CleanReviewNotes({ ingest: { state, cleanReview, choiceNote, sayRight } }: { ingest: Ingest }) {
  const pages = cleanReview !== null && state.kind === "ready" && state.submission !== null ? unreadPagesText(state.submission) : undefined;
  if (cleanReview === null && choiceNote === undefined) return null;
  return (
    <section className="mapping-run__notes" aria-label="Clean copy and personal data" data-clarity-mask="true">
      {choiceNote !== undefined && <p className="proposal-part__text">{choiceNote}</p>}
      {cleanReview !== null && <p className="proposal-part__text">{cleanReview.count === 0 ? CLEAN_TEXT.allBack : CLEAN_TEXT.open(cleanReview.count, cleanReview.open)}</p>}
      {pages !== undefined && <p className="proposal-part__text">{CLEAN_TEXT.pages(pages)}</p>}
      {cleanReview !== null && cleanReview.madeUp.length > 0 && (
        <>
          <p className="error" role="alert">
            {CLEAN_TEXT.madeUp}
          </p>
          <ul className="mapping-run__list" aria-label="Answers with a made-up value">
            {cleanReview.madeUp.map(({ name, value }) => (
              <li key={`${name}\n${value}`}>
                <code className="mono">{name}</code>: {value}{" "}
                <button type="button" className="small-button" aria-label={`${CLEAN_TEXT.isRight}: ${name}`} onClick={() => sayRight(name, value)}>
                  {CLEAN_TEXT.isRight}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export type IngestColumnProps = {
  ingest: Ingest;
  schemeName: string;
  environment: EnvironmentName;
  // The new business write. Without it, part 3 says that nothing is written.
  quote?: QuoteWrite;
  // The adjustment purpose of the drop (slice 5 Task 16). Without it, the adjustment is off.
  adjustment?: AdjustmentOffer;
  // The renewal purpose of the drop (slice 5 Task 17). Without it, the renewal is off.
  renewal?: AdjustmentOffer;
  // The open case. A quote request body with another CaseId is refused (quote request plan Task 25).
  caseId?: number;
  // Opens the case of the new record, from the result.
  onOpenCase?: (caseId: number) => void;
  onUnsent?: ReportUnsent;
  // The test of the ingestion, when the submission is a made-up document (slice 13 Task 39).
  score?: ReactNode;
  // The step that makes a clean copy, while the ingestion waits for one (slice 13 Task 44).
  clean?: ReactNode;
};

export function IngestColumn({ ingest, schemeName, environment, quote, adjustment, renewal, caseId, onOpenCase, onUnsent, score, clean }: IngestColumnProps) {
  // The person goes to a question from a mapped fact, from a "Shown because" line, or from the check.
  const [jump, setJump] = useState<QuestionJump | null>(null);
  const jumpTo = (name: string) => setJump((current) => ({ name, n: (current?.n ?? 0) + 1 }));
  const { state, rows, values, lookups, check, review } = ingest;
  const targets = decisionTargets(ingest);
  const refused = refusedRows(ingest);
  // The write knows whether the session can write (useQuoteWrite). A read-only session is the own login on live.
  const readOnly = quote !== undefined && !quote.writable;
  // A button that goes away on a press moves the focus to the title.
  const mapOffId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const toTitle = useRef(false);
  useEffect(() => {
    if (!toTitle.current) return;
    toTitle.current = false;
    focusTitle(title.current);
  });
  const thenTitle = (action: () => void) => () => {
    toTitle.current = true;
    action();
  };
  const leaving = useLeave();
  // Q2 of slice 19: after the write, the result is first and Action folds to one line. A new proposal is open again.
  const isFinished = quote?.progress?.kind === "finished";
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const wasFinished = useRef(isFinished);
  useEffect(() => {
    const isNew = isFinished && !wasFinished.current;
    wasFinished.current = isFinished;
    const heading = resultTitle.current;
    if (!isNew || heading === null) return;
    const scroll = heading.closest(".panel__scroll");
    if (scroll) scroll.scrollTop = 0;
    // The person can type in the chat while the write runs, so the focus moves only when no control has it.
    if (document.activeElement === null || document.activeElement === document.body) heading.focus({ preventScroll: true });
  }, [isFinished]);
  const workId = useId();
  const [openWork, setOpenWork] = useState<string>();
  const proposalId = quote?.proposal?.id;
  const workLine = foldedAction(quote, formatTime);
  const isFolded = workLine !== null && openWork !== proposalId;
  // A link of the strip goes to a group of the review, so the review opens first.
  const toFacts = (group: Parameters<typeof focusFactGroup>[0]) => {
    if (isFolded) flushSync(() => setOpenWork(proposalId));
    focusFactGroup(group);
  };
  const outdated = isOutdatedShown(ingest, quote);
  const mapOffer = mapOfferShown(ingest, quote);
  const checkArea = (
    <>
      {/* The element is always there, so a screen reader hears the text when it comes. */}
      <p className={ingest.removedAnswers.length > 0 ? "proposal-part__text" : "visually-hidden"} role="status" aria-label={INGEST_COLUMN_TEXT.removedAnswersLabel}>
        {ingest.removedAnswers.length > 0 && INGEST_COLUMN_TEXT.removedAnswers(ingest.removedAnswers)}
      </p>
      {ingest.defaultsRead?.kind === "failed" ? (
        // A failed read of Run again, or after a Publish, blocks the check and Confirm until a read ends well.
        <>
          <p className="error" role="alert">
            {ingest.defaultsRead.text}
          </p>
          <button type="button" className="small-button" onClick={thenTitle(ingest.retryDefaults)}>
            {INGEST_COLUMN_TEXT.tryAgain}
          </button>
        </>
      ) : outdated && ingest.defaultsRead === null ? (
        <>
          <p className="proposal-part__text">{INGEST_COLUMN_TEXT.outdated}</p>
          <button type="button" className="small-button" onClick={thenTitle(ingest.readAgain)}>
            {INGEST_COLUMN_TEXT.readAgain}
          </button>
        </>
      ) : (
        <CheckStatus check={check} rows={targets} pages={ingest.questions} causes={ingest.tableCauses} onChange={jumpTo} onCheck={ingest.checkNow} />
      )}
    </>
  );
  const noSubmission = "submission" in state && state.submission === null;
  // The sample is made-up data, and each check on live saves a copy. So no session on live gets the sample.
  const sample = environment !== "live";
  return (
    <article className="proposal manual-form">
      <PanelHeader>
        <h1 ref={title} className="proposal__title" tabIndex={-1}>
          {noSubmission ? INGEST_COLUMN_TEXT.formTitle : state.kind === "empty" ? INGEST_COLUMN_TEXT.title : submissionTitle(ingest, quote)}
        </h1>
        <LoopStrip stages={submissionStages(ingest, quote).map(({ facts, ...stage }) => ({ ...stage, links: facts?.map(({ group, text }) => ({ text, onPress: () => toFacts(group) })) }))} />
      </PanelHeader>
      {readOnly && <Banner kind="read-only" message={INGEST_COLUMN_TEXT.liveCheck} />}
      {isFinished && quote?.confirmed === true && <QuoteResultPart write={quote} titleRef={resultTitle} onOpenCase={onOpenCase} />}
      {score}
      {state.kind === "empty" ? (
        <SubmissionDrop
          schemeName={schemeName}
          schemeId={ingest.schemeId}
          caseId={caseId}
          onSubmission={(submission, mode, purpose, job) => void ingest.start(submission, mode, caseTarget(purpose, adjustment, renewal), job)}
          adjustment={adjustment === undefined ? undefined : offerView(adjustment)}
          renewal={renewal === undefined ? undefined : offerView(renewal)}
          onSample={sample ? ingest.startSample : undefined}
          convert={ingest.convert}
          jobs={ingest.jobs}
          onUnsent={onUnsent}
          needsClean={ingest.needsClean}
        />
      ) : (
        <>
          <Part n={2} title="Action" subtitle={review !== null ? "facts, decisions and the validation check" : "required questions and the validation check"}>
            {workLine !== null && (
              <div className="work-fold">
                <span>{workLine}</span>
                <button type="button" className="export-link" aria-expanded={!isFolded} aria-controls={workId} onClick={() => setOpenWork(isFolded ? proposalId : undefined)}>
                  <Chevron open={!isFolded} /> {isFolded ? INGEST_COLUMN_TEXT.showWork : INGEST_COLUMN_TEXT.hideWork}
                </button>
              </div>
            )}
            <div id={workId} className="submission-work" hidden={isFolded}>
              {state.kind === "cleaning" && clean}
              {state.kind !== "cleaning" && "submission" in state && <UnreadPagesNote pages={state.submission?.unreadPages} reads={ingest.pageReads} progress={ingest.jobs.progress} onSkip={ingest.skipPages} />}
              {(state.kind === "loading" || state.kind === "mapping") && (
                // One line for both states, so the time counts from the drop to the end of the mapping. The note of the pages has its
                // own line while the vision model reads, so this one is then hidden, and its time goes on.
                <div hidden={state.kind === "loading" && ingest.pageReads.some(({ status }) => status === "waiting" || status === "reading")}>
                  <MappingProgressView state={state.kind === "mapping" ? state.progress : null} progress={ingest.jobs.progress} />
                </div>
              )}
              {state.kind === "failed" && (
                <>
                  <p className="error" role="alert">
                    {state.text}
                  </p>
                  {state.byHand === true && (
                    <button type="button" className="small-button" onClick={ingest.startByHand}>
                      {INGEST_COLUMN_TEXT.byHand}
                    </button>
                  )}
                </>
              )}
              {state.kind === "ready" && review !== null && (
                <>
                  {state.review?.run !== undefined && <MappingRunNotes run={state.review.run} />}
                  <CleanReviewNotes ingest={ingest} />
                  <FactsReview ingest={ingest} jump={jump} jumpTo={jumpTo} />
                  {state.review?.run !== undefined && <MappingRunDetails run={state.review.run} onRetry={canRetry(ingest) ? (unitId) => void ingest.retryUnit(unitId) : undefined} retrying={ingest.retrying} progress={ingest.jobs.progress} />}
                  {checkArea}
                </>
              )}
              {state.kind === "ready" && review === null && (
                <>
                  {state.submission?.request !== undefined && <p className="proposal-part__text">{requestNote(state.submission.request)}</p>}
                  <RequestIssues ingest={ingest} />
                  <h3 className="manual-form__heading">{INGEST_COLUMN_TEXT.decisions}</h3>
                  {rows.length === 0 ? (
                    <p className="proposal-part__text">{INGEST_COLUMN_TEXT.noRows}</p>
                  ) : (
                    <ul className="manual-form__rows">
                      {rows.map((row, index) => (
                        <li key={row.name}>
                          <DecisionRow
                            id={decisionId(index + 1)}
                            number={index + 1}
                            messageAt={ingest.messageAt}
                            row={row}
                            values={values}
                            lookup={lookupOf(lookups, row)}
                            onAnswer={ingest.answer}
                            refused={refusedNav(refused, index + 1)}
                            addValue={addValueOf(ingest.lookupWrite, row)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                  <AllQuestions ingest={ingest} jump={jump} />
                  {checkArea}
                </>
              )}
            </div>
            {mapOffer !== undefined && (
              <>
                <button type="button" className="small-button" disabled={isMapOff({ offer: mapOffer, confirming: quote?.running === true })} aria-describedby={mapOffer.off && mapOffId} onClick={thenTitle(() => ingest.mapOpen())}>
                  {!ingest.needsClean ? INGEST_COLUMN_TEXT.mapNow : ingest.hasSignedCopy ? CLEAN_TEXT.mapAgain : CLEAN_TEXT.makeCopy}
                </button>
                {mapOffer.off !== undefined && (
                  <p id={mapOffId} className="proposal-part__text">
                    {mapOffer.off}
                  </p>
                )}
              </>
            )}
            {/* The quote run reads this submission's answers, so Remove waits until the run ends. */}
            <button type="button" className="small-button" disabled={isSubmissionRemoveOff({ quoteRuns: quote?.progress?.kind === "running", addingValue: ingest.addingValue })} onClick={() => leaving.ask(isQuoteWritten(quote) ? undefined : removeSubmissionQuestion({ form: noSubmission, answers: ingest.ownAnswers, isEdited: ingest.isEdited }), thenTitle(ingest.clear))}>
              {noSubmission ? INGEST_COLUMN_TEXT.removeForm : INGEST_COLUMN_TEXT.remove}
            </button>
          </Part>
          <Part n={3} title="Change" subtitle={quote?.confirmed ? "what was signed off" : "the exact thing to sign off"}>
            {quote === undefined || readOnly ? (
              <p className="proposal-part__text">{INGEST_COLUMN_TEXT.noWrite}</p>
            ) : state.kind === "ready" ? (
              <QuoteChange write={quote} postmanNote={state.submission?.kind === "quote-request"} />
            ) : (
              <p className="proposal-part__text">{INGEST_COLUMN_TEXT.waiting}</p>
            )}
          </Part>
          {quote?.confirmed === true && !isFinished && <QuoteResultPart write={quote} />}
          <LeaveBox leaving={leaving} />
        </>
      )}
    </article>
  );
}
