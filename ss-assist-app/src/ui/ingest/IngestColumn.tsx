import type { ReactNode } from "react";
import type { EnvironmentName } from "../../domain/environments";
import { Banner } from "../parts/Banner";
import { formatTime } from "../parts/SourceRow";
import { LoopStrip, Part, type Stage } from "../Proposal";
import { plural } from "../text";
import { DecisionRow } from "./DecisionRow";
import { SubmissionDrop } from "./SubmissionDrop";
import type { CheckState, Ingest } from "./useIngest";

// The proposal column of a submission, artboard S01 before the drop, and the manual form after it (slice 5 Task 3).
// Phase 1 has no Confirm. Part 3 says that nothing is written. Task 4 adds the check by itself and the stale state.

export const INGEST_COLUMN_TEXT = {
  title: "Quote from a submission: no proposal open",
  reading: "Reading the scheme defaults and the question set.",
  decisions: "Decisions",
  noRows: "Every required question in play has an answer.",
  checkTitle: "Validation check by the platform",
  checkNote: "The check is a POST. SchemeServe saves a copy of the request and the reply. It creates no quote.",
  checking: "Checking",
  notChecked: "Not checked",
  valid: "Valid",
  invalid: "Invalid",
  noneNamed:
    "SchemeServe named no question that Assist can show. A saved default of a table or multi-page row may have failed the check.",
  messageLabel: "Message from the platform",
  checkNow: "Check now",
  noWrite: "Nothing is written in this phase. Confirm comes with new business, in a later phase.",
  remove: "Remove the submission",
  liveCheck: "On live, Assist sends the check only. SchemeServe saves a copy of each check.",
} as const;

function CheckStatus({ check, onCheck }: { check: CheckState; onCheck: () => void }) {
  let className = "check-status";
  let body: ReactNode;
  if (check.kind === "checking") {
    body = <p className="check-status__title">{INGEST_COLUMN_TEXT.checking}</p>;
  } else if (check.kind === "failed") {
    body = (
      <>
        <p className="check-status__title">{INGEST_COLUMN_TEXT.notChecked}</p>
        <p className="check-status__text">{check.text}</p>
      </>
    );
  } else if (check.kind === "done" && check.result.status === "Valid") {
    className += " check-status--valid";
    body = (
      <>
        <p className="check-status__title">{INGEST_COLUMN_TEXT.valid}</p>
        <p className="check-status__text">
          Checked at {formatTime(check.at)} with {plural(check.answerCount, "answer", "answers")}.
        </p>
      </>
    );
  } else if (check.kind === "done" && check.result.status === "Invalid") {
    className += " check-status--invalid";
    const { questions } = check.result;
    body = (
      <>
        <p className="check-status__title">
          {questions.length === 0 ? INGEST_COLUMN_TEXT.invalid : `${INGEST_COLUMN_TEXT.invalid}: ${plural(questions.length, "question", "questions")}`}
        </p>
        <p className="check-status__text">
          Checked at {formatTime(check.at)} with {plural(check.answerCount, "answer", "answers")}.
        </p>
        {questions.length === 0 ? (
          <p className="check-status__text">{INGEST_COLUMN_TEXT.noneNamed}</p>
        ) : (
          <ul className="check-status__list" aria-label="Invalid questions">
            {questions.map((question) => (
              <li key={question.name}>
                <code className="mono">{question.name}</code>
                <span className="check-status__label"> {INGEST_COLUMN_TEXT.messageLabel}</span>
                {/* Core's message, as plain text only. */}
                <p className="check-status__message">{question.message}</p>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  } else {
    body = <p className="check-status__title">{INGEST_COLUMN_TEXT.notChecked}</p>;
  }
  return (
    <div className="check-status-box">
      <h3 className="manual-form__heading">{INGEST_COLUMN_TEXT.checkTitle}</h3>
      <div role="status" aria-label="Validation check" className={className}>
        {body}
      </div>
      <div className="check-status__actions">
        <button type="button" className="small-button" disabled={check.kind === "checking"} onClick={onCheck}>
          {INGEST_COLUMN_TEXT.checkNow}
        </button>
        <span className="check-status__label">{INGEST_COLUMN_TEXT.checkNote}</span>
      </div>
    </div>
  );
}

export type IngestColumnProps = {
  ingest: Ingest;
  schemeName: string;
  environment: EnvironmentName;
};

export function IngestColumn({ ingest, schemeName, environment }: IngestColumnProps) {
  const { state, rows, values, lookups, check } = ingest;
  const open = rows.filter((row) => row.missing.length > 0).length;
  const live = environment === "live";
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
              : "waiting",
      done: state.kind === "ready" && open === 0,
      current: state.kind === "ready",
    },
    { name: "Apply", status: live ? "not available on live" : "nothing to apply", done: false, current: false },
  ];
  return (
    <article className="proposal manual-form">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          {INGEST_COLUMN_TEXT.title}
        </h1>
        <LoopStrip stages={stages} />
      </header>
      {live && <Banner kind="read-only" message={INGEST_COLUMN_TEXT.liveCheck} />}
      {state.kind === "empty" ? (
        <SubmissionDrop schemeName={schemeName} onSubmission={(submission) => void ingest.start(submission)} />
      ) : (
        <>
          <Part n={2} title="Action" subtitle="required questions and the validation check">
            {state.kind === "loading" && (
              <p className="proposal-part__text" aria-live="polite">
                {INGEST_COLUMN_TEXT.reading}
              </p>
            )}
            {state.kind === "failed" && (
              <p className="error" role="alert">
                {state.text}
              </p>
            )}
            {state.kind === "ready" && (
              <>
                <h3 className="manual-form__heading">{INGEST_COLUMN_TEXT.decisions}</h3>
                {rows.length === 0 ? (
                  <p className="proposal-part__text">{INGEST_COLUMN_TEXT.noRows}</p>
                ) : (
                  <ul className="manual-form__rows">
                    {rows.map((row, index) => (
                      <li key={row.name}>
                        <DecisionRow
                          number={index + 1}
                          row={row}
                          values={values}
                          lookup={row.control.kind === "lookup" && row.control.lookupId !== null ? lookups.get(row.control.lookupId) : undefined}
                          onAnswer={ingest.answer}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <CheckStatus check={check} onCheck={ingest.checkNow} />
              </>
            )}
            <button type="button" className="small-button" onClick={ingest.clear}>
              {INGEST_COLUMN_TEXT.remove}
            </button>
          </Part>
          <Part n={3} title="Change" subtitle="the exact thing to sign off">
            <p className="proposal-part__text">{INGEST_COLUMN_TEXT.noWrite}</p>
          </Part>
        </>
      )}
    </article>
  );
}
