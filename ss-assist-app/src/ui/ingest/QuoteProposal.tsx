import { useId } from "react";
import type { Step, StepResult } from "../../domain/proposal";
import { PROPOSED_CLIENT_TEXT } from "../../domain/quote/proposed-client";
import { HeldReasons } from "../case/StatusResult";
import { EnvTag } from "../EnvTag";
import { ConfirmBox, type ConfirmState } from "../parts/ConfirmBox";
import { IssueRow } from "../parts/IssueRow";
import { EMAIL_OPERATIONS, Part } from "../Proposal";
import { RESULT_LABEL } from "../SchemeEditParts";
import { plainCell } from "../plain-read-back";
import { EMPTY } from "../plain-values";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { ClientAgentPick } from "./ClientAgentPick";
import type { QuoteWrite } from "../../jobs/submission/useQuoteWrite";
import { WorkingLine } from "../parts/WorkingLine";
import {
  ADJUSTMENT_VIEW_TEXT,
  beforeText,
  caseValuesOf,
  changeCount,
  confirmTextOf,
  dateNotes,
  messageLines,
  POSTMAN_NOTE_TEXT,
  postmanLines,
  purposeText,
  QUOTE_PROPOSAL_VIEW_TEXT,
  quoteResultOf,
  RENEWAL_VIEW_TEXT,
  sizeText,
  SOURCE_LABEL,
  valuesOf,
} from "../../jobs/submission/quote-words";

// Parts 3 and 4 of a submission for new business, artboards S06 (the proposal), S08 (done), and S09 (held and failed).
// Step 2 attaches the submission to the new case (slice 5 Task 15). It has an include box and a visible box, and both
// lock after Confirm. Its result shows apart from the quote result, as artboard S08 shows.
// The proposal shows only with the check Valid for the current body. Before and after come from the record values of
// the step: the default from :initialise and the value of the draft. Text from Core shows as plain text only.
// Slice 5 Task 16, artboard S10: for an adjustment, step 1 shows only the answers that change, with before from the
// latest record of the case, and a date control for the effective date. It has no client or agent pick.
// Slice 5 Task 17: a renewal shows the same step with no date control. Core starts the renewal on the renewal date of
// the case (QA/BLL/CaseRecordCreationService.cs:421).

// An answer of the request, as Assist sends it. An empty answer has a word, because it takes off a tick of the case or of the
// default.
const sentCell = (value: string | undefined) => (value === "" ? EMPTY : value);

type StateLabel = { label: string; kind: string };

// "Included" or "Left out" before Confirm, and the result of the step after it.
function stateOf(result: StepResult | undefined, included: boolean): StateLabel {
  if (result) return { label: RESULT_LABEL[result.state], kind: result.state.replace(" ", "-") };
  return included ? { label: "Included", kind: "included" } : { label: "Left out", kind: "left-out" };
}

function QuoteStepRow({ step, state, noSubmission }: { step: Step; state: StateLabel; noSubmission: boolean }) {
  const { before, after, answerCount, inceptionDate, expiryDate } = valuesOf(step);
  const names = Object.keys(after);
  return (
    <li className="step-row" aria-label={`Step ${step.n}: Create the quote`}>
      <div className="step-row__head">
        <span className="step-row__n">{step.n}</span>
        <span className="step-row__label">Create the quote</span>
        <span className="step-row__state">
          <span className={`state-label state-label--${state.kind}`}>{state.label}</span>
        </span>
      </div>
      <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.quoteSummary(answerCount)}</p>
      <div className="step-row__lands">
        <span className="step-row__lands-label">{QUOTE_PROPOSAL_VIEW_TEXT.landsOn}</span>
        <EnvTag environment={step.destination.environment} />
        <span>{QUOTE_PROPOSAL_VIEW_TEXT.newCase}</span>
      </div>
      <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.noCase}</p>
      <ul className="quote-step__counts">
        <li>{noSubmission ? QUOTE_PROPOSAL_VIEW_TEXT.fromAnswers(names.length) : QUOTE_PROPOSAL_VIEW_TEXT.fromDraft(names.length)}</li>
        <li>{QUOTE_PROPOSAL_VIEW_TEXT.atDefault(Math.max(0, answerCount - names.length))}</li>
      </ul>
      {(inceptionDate !== undefined || expiryDate !== undefined) && (
        <p className="proposal-part__text">
          {QUOTE_PROPOSAL_VIEW_TEXT.coverDates}
          {inceptionDate !== undefined && ` ${QUOTE_PROPOSAL_VIEW_TEXT.inception} ${inceptionDate}`}
          {expiryDate !== undefined && ` ${QUOTE_PROPOSAL_VIEW_TEXT.expiry} ${expiryDate}`}
        </p>
      )}
      {names.length > 0 && (
        <details className="quote-step__answers">
          <summary>{QUOTE_PROPOSAL_VIEW_TEXT.showAnswers(names.length)}</summary>
          <div className="step-diff__scroll" role="region" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.answersTable} tabIndex={0}>
            <table className="step-diff" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.answersTable}>
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Before, the default</th>
                  <th scope="col">After</th>
                  <th scope="col">From</th>
                </tr>
              </thead>
              <tbody>
                {names.map((name) => (
                  <tr key={name}>
                    <td>
                      <code className="step-diff__path">{name}</code>
                    </td>
                    <td>{beforeText(before[name])}</td>
                    <td>{sentCell(after[name]?.value)}</td>
                    <td>{after[name] ? SOURCE_LABEL[after[name].source] : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </li>
  );
}

// The step of an adjustment or a renewal: only the answers that change, with before from the case. An adjustment has
// a date control for the effective date. A renewal has a note on its start date.
function CaseStepRow({ step, state, write }: { step: Step; state: StateLabel; write: QuoteWrite }) {
  const dateId = useId();
  const renewal = step.operation === "quote.renew";
  const text = renewal ? RENEWAL_VIEW_TEXT : ADJUSTMENT_VIEW_TEXT;
  const { before, after, names, caseRecordId, expiry } = caseValuesOf(step);
  const { note, backNote } = dateNotes(step, write);
  return (
    <li className="step-row" aria-label={`Step ${step.n}: ${text.label}`}>
      <div className="step-row__head">
        <span className="step-row__n">{step.n}</span>
        <span className="step-row__label">{text.label}</span>
        <span className="step-row__state">
          <span className={`state-label state-label--${state.kind}`}>{state.label}</span>
        </span>
      </div>
      <p className="proposal-part__text">{text.summary(names.length)}</p>
      {/* With no case id or record id, the line does not show. */}
      {write.caseId !== undefined && caseRecordId !== null && (
        <div className="step-row__lands">
          <span className="step-row__lands-label">{QUOTE_PROPOSAL_VIEW_TEXT.landsOn}</span>
          <EnvTag environment={step.destination.environment} />
          <span>{text.landsOn(write.caseId, caseRecordId)}</span>
        </div>
      )}
      {renewal ? (
        <p className="proposal-part__text">{RENEWAL_VIEW_TEXT.start}</p>
      ) : (
        <div className="adjustment-date">
          <label htmlFor={dateId} className="manual-form__heading">
            {ADJUSTMENT_VIEW_TEXT.date}
          </label>{" "}
          <input id={dateId} type="date" value={write.effectiveDate} disabled={write.confirmed} onChange={(event) => write.setEffectiveDate(event.target.value)} />
          <p className="proposal-part__text">{note}</p>
          {write.effectiveFromFact && backNote !== null && <p className="proposal-part__text">{backNote}</p>}
          {expiry !== undefined && <p className="proposal-part__text">{expiry}</p>}
        </div>
      )}
      {names.length > 0 && (
        <div className="step-diff__scroll" role="region" aria-label={ADJUSTMENT_VIEW_TEXT.answersTable} tabIndex={0}>
          <table className="step-diff" aria-label={ADJUSTMENT_VIEW_TEXT.answersTable}>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">{ADJUSTMENT_VIEW_TEXT.before}</th>
                <th scope="col">After</th>
                <th scope="col">From</th>
              </tr>
            </thead>
            <tbody>
              {names.map((name) => (
                <tr key={name}>
                  <td>
                    <code className="step-diff__path">{name}</code>
                  </td>
                  <td>{before[name]?.value ?? ADJUSTMENT_VIEW_TEXT.noAnswer}</td>
                  <td>{sentCell(after[name]?.value)}</td>
                  <td>{after[name] ? SOURCE_LABEL[after[name].source] : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

function QuoteResultView({ write }: { write: QuoteWrite }) {
  const { progress, detail } = write;
  if (progress === undefined) return <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.notRun}</p>;
  if (progress.kind === "running") {
    return <WorkingLine text={purposeText(write).running} live={false} className="proposal-part__text" />;
  }
  const step = progress.run.result.steps[0];
  if (step === undefined) return <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.notRun}</p>;
  const lines = messageLines(step);
  const { result, record, premium } = quoteResultOf(detail);
  const rows = progress.run.result.readBack;
  return (
    <div role="group" aria-label={purposeText(write).result} className="quote-result">
      <p className={`step-result__state step-result__state--${step.state.replace(" ", "-")}`}>{RESULT_LABEL[step.state]}</p>
      {lines.map((line, index) => (
        <p key={index} className="proposal-part__text">
          {line}
        </p>
      ))}
      {premium !== undefined && <p className="proposal-part__text">{premium}</p>}
      {detail?.client !== undefined &&
        (detail.client.ok ? (
          detail.client.differences.map((field) => (
            <p key={field} className="proposal-part__text">
              {PROPOSED_CLIENT_TEXT.differs(PROPOSED_CLIENT_TEXT.fields[field])}
            </p>
          ))
        ) : (
          <p className="proposal-part__text">{PROPOSED_CLIENT_TEXT.notRead}</p>
        ))}
      {detail?.referrals !== undefined && <HeldReasons referrals={detail.referrals} />}
      {result?.kind === "failed" && result.errors.length > 0 && (
        <ul className="quote-result__errors" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.errors}>
          {result.errors.map((error, index) => (
            <li key={index}>{`${error.questionName}: ${error.errorMessage}`}</li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <div className="step-diff__scroll" role="region" aria-label="Read-back" tabIndex={0}>
          <table className="step-diff" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.differences}>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Answer sent</th>
                <th scope="col">Answer stored</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.field}>
                  <td>
                    <code className="step-diff__path">{row.field}</code>
                  </td>
                  <td>{plainCell(row.intended)}</td>
                  <td>{plainCell(row.readBack)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {record !== null && <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.documents}</p>}
    </div>
  );
}

function AttachStepRow({ step, state, write }: { step: Step; state: StateLabel; write: QuoteWrite }) {
  const fileName = typeof step.after?.fileName === "string" ? step.after.fileName : "";
  const bytes = typeof step.after?.bytes === "number" ? step.after.bytes : 0;
  const locked = write.confirmed;
  const included = write.attachIncluded;
  return (
    <li className={included ? "step-row" : "step-row step-row--left-out"} aria-label={`Step ${step.n}: Attach the file`}>
      <div className="step-row__head">
        <span className="step-row__n">{step.n}</span>
        <span className="step-row__label">Attach the file</span>
        <span className="step-row__state">
          <label className="step-row__include">
            <input
              type="checkbox"
              aria-label={QUOTE_PROPOSAL_VIEW_TEXT.include(step.n)}
              checked={included}
              disabled={locked}
              onChange={(event) => write.setAttachIncluded(event.target.checked)}
            />
            <span aria-hidden="true">Include</span>
          </label>
          <span className={`state-label state-label--${state.kind}`}>{state.label}</span>
        </span>
      </div>
      <p className="proposal-part__text">{purposeText(write).attachSummary}</p>
      {write.isFromCleanCopy && <p className="proposal-part__text">{CLEAN_TEXT.attach}</p>}
      <div className="step-row__lands">
        <span className="step-row__lands-label">{QUOTE_PROPOSAL_VIEW_TEXT.landsOn}</span>
        <EnvTag environment={step.destination.environment} />
        <span>{QUOTE_PROPOSAL_VIEW_TEXT.newRecord}</span>
      </div>
      <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.noFile}</p>
      <dl className="step-row__groups">
        <dt>{QUOTE_PROPOSAL_VIEW_TEXT.file}</dt>
        <dd>{fileName}</dd>
        <dt>{QUOTE_PROPOSAL_VIEW_TEXT.size}</dt>
        <dd>{sizeText(bytes)}</dd>
      </dl>
      {step.dependsOn && step.dependsOn.length > 0 && (
        <>
          <p className="step-row__depends">{QUOTE_PROPOSAL_VIEW_TEXT.dependsOn(step.dependsOn[0]!)}</p>
          <p className="proposal-part__text">{purposeText(write).runsAfter}</p>
        </>
      )}
      <label className="step-row__include">
        <input type="checkbox" checked={write.visible} disabled={locked} onChange={(event) => write.setVisible(event.target.checked)} />{" "}
        {QUOTE_PROPOSAL_VIEW_TEXT.visible}
      </label>
    </li>
  );
}

// The result of step 2, apart from the quote result. The text is Assist's own, from attach-step.ts.
function AttachResultView({ write }: { write: QuoteWrite }) {
  const { progress } = write;
  if (progress?.kind !== "finished") return null;
  const step = progress.run.result.steps.find((result) => result.n === 2);
  if (step === undefined) return null;
  const lines = messageLines(step);
  return (
    <div role="group" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.attachResult} className="quote-result">
      <p className={`step-result__state step-result__state--${step.state.replace(" ", "-")}`}>{RESULT_LABEL[step.state]}</p>
      {lines.map((line, index) => (
        <p key={index} className="proposal-part__text">
          {line}
        </p>
      ))}
    </div>
  );
}

function PostmanNote({ forCase }: { forCase: boolean }) {
  const lines = postmanLines(forCase);
  return (
    <div role="note" aria-label={POSTMAN_NOTE_TEXT.label}>
      <p className="proposal-part__text">{`${POSTMAN_NOTE_TEXT.label}:`}</p>
      <ul className="quote-step__counts">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

// The state of the Confirm box. The job gives the reason that it is off.
function confirmState({ progress, confirmOff, confirm }: QuoteWrite): ConfirmState {
  if (progress !== undefined) return { kind: "confirmed" };
  return confirmOff === undefined ? { kind: "enabled", onConfirm: confirm } : { kind: "blocked", reason: confirmOff };
}

// Part 3, Change. In a read-only session, the caller does not show it. postmanNote is true for a quote
// request.
export function QuoteChange({ write, postmanNote = false }: { write: QuoteWrite; postmanNote?: boolean }) {
  const { proposal } = write;
  const step = proposal?.change.steps[0];
  const attach = proposal?.change.steps.find((entry) => entry.operation === "case.attach-file");
  const results = write.progress?.kind === "finished" ? write.progress.run.result.steps : [];
  const { issues } = write;
  const attachRuns = attach !== undefined && write.attachIncluded;
  return (
    <>
      {write.previousRun !== null && <p className="proposal-part__text">{write.previousRun}</p>}
      {/* An adjustment and a renewal keep the client and the agent of the case (CaseRecordCreationService.cs:394-396,
          :417-419). */}
      {write.purpose === "new-business" && (
        <ClientAgentPick
          locked={write.confirmed}
          viaAgent={write.viaAgent}
          client={write.client}
          newClient={write.newClient}
          autoClientSearch={write.autoClientSearch}
          clientSearch={write.clientSearch}
          onClientSearch={write.searchClients}
          onClientPick={write.pickClient}
          onClientClear={write.clearClient}
          clientNote={write.clientNote}
          agent={write.agent}
          agentSearch={write.agentSearch}
          onAgentSearch={write.searchAgents}
          onAgentPick={write.pickAgent}
          onAgentClear={write.clearAgent}
          agentNote={write.agentNote}
        />
      )}
      {proposal === null || step === undefined ? (
        <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.waiting}</p>
      ) : (
        <>
          <h3 className="manual-form__heading">{QUOTE_PROPOSAL_VIEW_TEXT.steps}</h3>
          {issues.length > 0 && (
            <ul className="issue-list" aria-label="Issues">
              {issues.map((issue) => (
                <IssueRow key={issue.id} issue={issue} />
              ))}
            </ul>
          )}
          {postmanNote && <PostmanNote forCase={write.purpose !== "new-business"} />}
          <ol className="step-list" aria-label="Changes">
            {step.operation === "quote.adjust" || step.operation === "quote.renew" ? (
              <CaseStepRow step={step} state={stateOf(results.find((result) => result.n === step.n), true)} write={write} />
            ) : (
              <QuoteStepRow step={step} state={stateOf(results.find((result) => result.n === step.n), true)} noSubmission={write.noSubmission} />
            )}
            {attach !== undefined && <AttachStepRow step={attach} state={stateOf(results.find((result) => result.n === attach.n), write.attachIncluded)} write={write} />}
          </ol>
          <ConfirmBox
            count={changeCount(write)}
            environment={proposal.environment}
            state={confirmState(write)}
            text={confirmTextOf(step, write.caseId, proposal.environment, attachRuns)}
            emails={EMAIL_OPERATIONS.has(step.operation)}
          />
        </>
      )}
    </>
  );
}

export function QuoteResultPart({ write }: { write: QuoteWrite }) {
  return (
    <Part n={4} title="Result" subtitle="what happened">
      <QuoteResultView write={write} />
      <AttachResultView write={write} />
      {write.runAgain !== undefined && (
        <>
          <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.runAgainHint}</p>
          <button type="button" className="small-button" onClick={write.runAgain}>
            {QUOTE_PROPOSAL_VIEW_TEXT.runAgain}
          </button>
        </>
      )}
    </Part>
  );
}
