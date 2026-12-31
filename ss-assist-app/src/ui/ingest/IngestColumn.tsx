import { useEffect, useId, useRef, type ReactNode } from "react";
import type { EnvironmentName } from "../../domain/environments";
import type { Submission } from "../../domain/ingest/submission";
import { markdownDocument } from "../../domain/office/file-document";
import { Banner } from "../parts/Banner";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { removeSubmissionQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { formatTime } from "../parts/SourceRow";
import { LoopStrip, Part, type Stage } from "../Proposal";
import { plural } from "../text";
import { MAP_BUTTON } from "../../domain/chat/tools/ingest";
import { addValueOf } from "./AddLookupValue";
import { DecisionRow } from "./DecisionRow";
import { FactsReview, reviewDecisionId } from "./FactsReview";
import { SubmissionDrop, type Purpose } from "./SubmissionDrop";
import type { AdjustTarget, CheckState, Ingest } from "./useIngest";
import type { MappingProgress } from "./mapping-run";
import { CLEAN_TEXT, unreadPagesText } from "./clean-rule";
import { MappingRunDetails, MappingRunNotes, retryingText } from "./MappingRunView";
import { UnreadPagesNote } from "./UnreadPagesNote";
import { WorkingLine } from "../parts/WorkingLine";
import { QuoteChange, QuoteResultPart } from "./QuoteProposal";
import { isQuoteWritten, type QuoteWrite } from "./useQuoteWrite";
import type { ManualRow } from "../../domain/ingest/manual-rows";
import { offerView, type AdjustmentOffer } from "./adjustment-offer";
import { COVER_KEYS, ID_KEYS, requestNote, type RequestIssue } from "../../domain/quote/quote-request";
import type { ReportUnsent } from "../useUnsent";

// The proposal column of a submission, artboard S01 before the drop. After it: the progress of the model job, then the
// facts review (slice 5 Tasks 10 and 11), or the manual form (Tasks 3 and 4). With the check Valid, part 3 shows the new
// business proposal, and Confirm (Task 14). In a read-only session, part 3 says that nothing is written.

export const INGEST_COLUMN_TEXT = {
  title: "Quote from a submission: no proposal open",
  // A form with no submission, from "Get quote" (slice 13 Task 47).
  formTitle: "New quote: answer the required questions",
  removeForm: "Remove the form",
  reading: "Reading the scheme defaults and the question set.",
  extracting: "Reading the facts of the submission with the model.",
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
  messageLabel: "Message from the platform",
  checkNow: "Check now",
  checkNowAnyway: "Check now anyway",
  checkAgain: "Check again",
  openDecisions: "The check runs by itself when you close the last one.",
  runsAgain: "The check runs again after each change.",
  noWrite: "Nothing is written here. A read-only session has no Confirm.",
  remove: "Remove the submission",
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

// The rows of the issues of a quote request (slice 5 Task 22). Each issue blocks Confirm until the person leaves it out.
// A left-out issue shows as one line with Undo, as a fact marked as not needed does. The texts hold answer names only.
export const REQUEST_ISSUE_TEXT = {
  heading: "Issues of the quote request",
  leaveOut: "Leave out",
  undo: "Undo",
  leftOut: "left out",
  unknownName: (name: string) => `${name}: the published question set has no question or column of this name. Leave out removes the answer from the body.`,
  coverDate: (key: string) => `${key}: Assist cannot read this date. Use yyyy-MM-dd, or yyyy-MM-ddT00:00:00. Leave out sends no ${key}.`,
  sameCell: (plain: string, hash: string) => `${plain} and ${hash} are the same cell. Leave out sends ${hash} only.`,
  // Quote request plan Task 25.
  renewalDate: (key: string) => `${key}: a renewal has no date. SchemeServe starts the renewal on the renewal date of the case. Leave out sends no ${key}.`,
  expiryOrder: (expiry: string, from: string) =>
    `ExpiryDate: ${expiry} is on or before ${from}. SchemeServe writes the expiry date with no check. Leave out sends no ExpiryDate.`,
  unusedId: (key: string, purpose: string) => `${key}: not used for ${purpose}. The case keeps its own. Leave out sends no ${key}.`,
} as const;

// The name of an issue, for its row label and its left-out line.
function issueName(issue: RequestIssue): string {
  if (issue.kind === "unknown-name") return issue.name;
  if (issue.kind === "cover-date" || issue.kind === "renewal-date") return COVER_KEYS[issue.field];
  if (issue.kind === "unused-id") return ID_KEYS[issue.field];
  if (issue.kind === "expiry-order") return COVER_KEYS.expiryDate;
  return `${issue.names[0]} and ${issue.names[1]}`;
}

function issueText(issue: RequestIssue): string {
  if (issue.kind === "unknown-name") return REQUEST_ISSUE_TEXT.unknownName(issue.name);
  if (issue.kind === "cover-date") return REQUEST_ISSUE_TEXT.coverDate(COVER_KEYS[issue.field]);
  if (issue.kind === "renewal-date") return REQUEST_ISSUE_TEXT.renewalDate(COVER_KEYS[issue.field]);
  if (issue.kind === "expiry-order") return REQUEST_ISSUE_TEXT.expiryOrder(issue.expiry, issue.from);
  if (issue.kind === "unused-id") return REQUEST_ISSUE_TEXT.unusedId(ID_KEYS[issue.field], issue.purpose === "renewal" ? "a renewal" : "an adjustment");
  return REQUEST_ISSUE_TEXT.sameCell(issue.names[0], issue.names[1]);
}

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

function focusDecision(n: number) {
  const element = document.getElementById(decisionId(n));
  if (!element) return;
  // jsdom has no scrollIntoView.
  element.scrollIntoView?.({ block: "nearest" });
  element.focus();
}

// The number of the decision row of an invalid question, by its name or a part name, with no regard to case.
function decisionOf(rows: readonly DecisionTarget[], name: string): number | null {
  const key = name.toLowerCase();
  const row = rows.find((item) => item.name.toLowerCase() === key || item.parts.some((part) => part.name.toLowerCase() === key));
  return row === undefined ? null : row.number;
}

// A decision row as the validation status links to it.
type DecisionTarget = { number: number; name: string; parts: readonly { name: string }[] };

function checkedText(at: string, answerCount: number): string {
  return `Checked at ${formatTime(at)} with ${plural(answerCount, "answer", "answers")}.`;
}

function CheckStatus({ check, rows, onCheck }: { check: CheckState; rows: readonly DecisionTarget[]; onCheck: () => void }) {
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
    const { questions } = check;
    body = (
      <>
        <p className="check-status__title">
          {questions.length === 0 ? INGEST_COLUMN_TEXT.invalid : `${INGEST_COLUMN_TEXT.invalid}: ${plural(questions.length, "question", "questions")}`}
        </p>
        <p className="check-status__text">{checkedText(check.at, check.answerCount)}</p>
        <p className="check-status__text">{INGEST_COLUMN_TEXT.runsAgain}</p>
        {questions.length === 0 ? (
          <p className="check-status__text">{INGEST_COLUMN_TEXT.noneNamed}</p>
        ) : (
          <ul className="check-status__list" aria-label="Invalid questions">
            {questions.map((question) => {
              const n = decisionOf(rows, question.name);
              return (
                <li key={question.name}>
                  <code className="mono">{question.name}</code>
                  {n !== null && (
                    <>
                      {" "}
                      <button type="button" className="check-status__link" onClick={() => focusDecision(n)}>
                        Go to D{n}
                      </button>
                    </>
                  )}
                  <span className="check-status__label"> {INGEST_COLUMN_TEXT.messageLabel}</span>
                  {/* Core's message, as plain text only. */}
                  <p className="check-status__message">{question.message}</p>
                </li>
              );
            })}
          </ul>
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
      <h3 className="manual-form__heading">{INGEST_COLUMN_TEXT.checkTitle}</h3>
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

// The progress of the model job, in fixed text with counts only.
function progressText(progress: MappingProgress, atWork: string): string {
  if (progress.step === "extract") return INGEST_COLUMN_TEXT.extracting;
  if (progress.step === "units") {
    const done = `Mapping the facts: ${progress.done} of ${plural(progress.total, "unit", "units")} done${atWork}.`;
    return progress.retrying === undefined ? done : `${done} ${retryingText(progress.retrying)}`;
  }
  return `Clef is choosing options: ${progress.done} of ${plural(progress.total, "decision", "decisions")} done${atWork}.`;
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
  onUnsent?: ReportUnsent;
  // The test of the ingestion, when the submission is a made-up document (slice 13 Task 39).
  score?: ReactNode;
  // The step that makes a clean copy, while the ingestion waits for one (slice 13 Task 44).
  clean?: ReactNode;
};

// The case of the purpose: the target of an offered adjustment or renewal, or null for new business.
function caseTarget(purpose: Purpose, adjustment: AdjustmentOffer | undefined, renewal: AdjustmentOffer | undefined): AdjustTarget | null {
  if (purpose === "adjustment" && adjustment?.offered) return adjustment.target;
  if (purpose === "renewal" && renewal?.offered) return renewal.target;
  return null;
}

// The Apply stage of the loop strip.
function applyStatus(quote: QuoteWrite | undefined): string {
  if (quote === undefined) return "nothing to apply";
  if (!quote.writable) return "not available on live";
  if (quote.progress?.kind === "running") return "running";
  // After the run, the state of step 1: done, held, failed, not run, or outcome unknown (artboards S08 and S09).
  if (quote.progress?.kind === "finished") return quote.progress.run.result.steps[0]?.state ?? "not run";
  if (quote.outdated) return "blocked";
  return quote.proposal === null ? "waiting for a Valid check" : "waiting for Confirm";
}

// The Markdown file of the person, also while the model reads it (slice 19 Task 25). "Sanitise data" has its own View.
function SubmissionView({ submission }: { submission: Submission | null }) {
  if (submission?.kind !== "markdown") return null;
  const { name, text } = submission;
  return (
    <div className="export-row">
      <ViewButton label={`${FILE_VIEWER_TEXT.view} ${name}`} file={() => markdownDocument(name, text, "submission")} />
    </div>
  );
}

export function IngestColumn({ ingest, schemeName, environment, quote, adjustment, renewal, caseId, onUnsent, score, clean }: IngestColumnProps) {
  const { state, rows, values, lookups, check, review } = ingest;
  const open = review !== null ? review.counts.needYou : rows.filter((row) => row.open).length;
  const targets: DecisionTarget[] =
    review !== null
      ? ingest.reviewRows.map(({ decision }) => ({ number: decision.number, name: decision.name, parts: decision.parts }))
      : rows.map((row: ManualRow, index) => ({ number: index + 1, name: row.name, parts: row.parts }));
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
  // A quote that the person confirmed needs no new check.
  const outdated = ingest.outdated && quote?.confirmed !== true;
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
        <CheckStatus check={check} rows={targets} onCheck={ingest.checkNow} />
      )}
    </>
  );
  const noSubmission = "submission" in state && state.submission === null;
  // The sample is made-up data, and each check on live saves a copy. So no session on live gets the sample.
  const sample = environment !== "live";
  const sources = ingest.sources.length;
  const stages: Stage[] = [
    { name: "Load", status: `${plural(sources, "source", "sources")} read`, done: sources > 0, current: state.kind === "loading" },
    {
      name: "Act",
      status:
        state.kind === "empty"
          ? "waiting for a submission"
          : state.kind === "ready"
            ? `${plural(open, "decision", "decisions")} open`
            : state.kind === "failed"
              ? "stopped"
              : state.kind === "mapping"
                ? "the model maps the submission"
                : state.kind === "cleaning"
                  ? "waiting for your clean copy"
                : "waiting",
      done: state.kind === "ready" && open === 0,
      current: state.kind === "ready" || state.kind === "mapping" || state.kind === "cleaning",
    },
    {
      name: "Apply",
      status: applyStatus(quote),
      done: quote?.progress?.kind === "finished" && quote.progress.run.result.steps[0]?.state === "done",
      current: quote?.proposal !== null && quote?.proposal !== undefined && quote.progress?.kind !== "finished",
    },
  ];
  return (
    <article className="proposal manual-form">
      <PanelHeader>
        <h1 ref={title} className="proposal__title" tabIndex={-1}>
          {noSubmission ? INGEST_COLUMN_TEXT.formTitle : INGEST_COLUMN_TEXT.title}
        </h1>
        <LoopStrip stages={stages} />
      </PanelHeader>
      {readOnly && <Banner kind="read-only" message={INGEST_COLUMN_TEXT.liveCheck} />}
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
          {state.kind !== "cleaning" && "submission" in state && <SubmissionView submission={state.submission} />}
          <Part n={2} title="Action" subtitle={review !== null ? "facts, decisions and the validation check" : "required questions and the validation check"}>
            {state.kind === "cleaning" && clean}
            {state.kind !== "cleaning" && "submission" in state && <UnreadPagesNote pages={state.submission?.unreadPages} reads={ingest.pageReads} progress={ingest.jobs.progress} onSkip={ingest.skipPages} />}
            {(state.kind === "loading" || state.kind === "mapping") && (
              // One line for both states, so the time counts from the drop to the end of the mapping. The note of the pages has its
              // own line while the vision model reads, so this one is then hidden, and its time goes on.
              <div hidden={state.kind === "loading" && ingest.pageReads.some(({ status }) => status === "waiting" || status === "reading")}>
                <WorkingLine text={(atWork) => (state.kind === "loading" ? INGEST_COLUMN_TEXT.reading : progressText(state.progress, atWork))} progress={ingest.jobs.progress} />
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
                <FactsReview ingest={ingest} />
                {state.review?.run !== undefined && <MappingRunDetails run={state.review.run} onRetry={ingest.needsClean && ingest.cleanReview === null ? undefined : (unitId) => void ingest.retryUnit(unitId)} retrying={ingest.retrying} progress={ingest.jobs.progress} />}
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
                          lookup={row.control.kind === "lookup" && row.control.lookupId !== null ? lookups.get(row.control.lookupId) : undefined}
                          onAnswer={ingest.answer}
                          addValue={addValueOf(ingest.lookupWrite, row)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {checkArea}
              </>
            )}
            {ingest.mapOffer !== undefined && quote?.confirmed !== true && (
              <>
                <button type="button" className="small-button" disabled={ingest.mapOffer.off !== undefined || quote?.running === true} aria-describedby={ingest.mapOffer.off && mapOffId} onClick={thenTitle(() => ingest.mapOpen())}>
                  {!ingest.needsClean ? INGEST_COLUMN_TEXT.mapNow : ingest.hasSignedCopy ? CLEAN_TEXT.mapAgain : CLEAN_TEXT.makeCopy}
                </button>
                {ingest.mapOffer.off !== undefined && (
                  <p id={mapOffId} className="proposal-part__text">
                    {ingest.mapOffer.off}
                  </p>
                )}
              </>
            )}
            {/* The quote run reads this submission's answers, so Remove waits until the run ends. */}
            <button type="button" className="small-button" disabled={quote?.progress?.kind === "running" || ingest.addingValue} onClick={() => leaving.ask(isQuoteWritten(quote) ? undefined : removeSubmissionQuestion({ form: noSubmission, answers: ingest.ownAnswers }), thenTitle(ingest.clear))}>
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
          {quote?.confirmed === true && <QuoteResultPart write={quote} />}
          <LeaveBox leaving={leaving} />
        </>
      )}
    </article>
  );
}
