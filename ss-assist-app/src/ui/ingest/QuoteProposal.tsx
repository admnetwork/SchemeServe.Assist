import { useId, type ReactNode, type Ref } from "react";
import type { Step, StepResult } from "../../domain/proposal";
import { PROPOSED_CLIENT_TEXT } from "../../domain/quote/proposed-client";
import type { AfterAnswer } from "../../domain/quote/quote-proposal";
import { HeldReasons } from "../case/StatusResult";
import { EnvTag } from "../EnvTag";
import { WarningIcon } from "../icons";
import { Banner } from "../parts/Banner";
import { ConfirmBox, type ConfirmState } from "../parts/ConfirmBox";
import { IssueRow } from "../parts/IssueRow";
import { EMAIL_OPERATIONS } from "../../jobs/email-warning";
import { Part } from "../Proposal";
import { RESULT_LABEL } from "../SchemeEditParts";
import { plainCell } from "../../jobs/scheme/plain-read-back";
import { EMPTY } from "../../jobs/scheme/plain-values";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { ReadBackTable } from "../parts/ReadBackTable";
import { formatTime } from "../parts/SourceRow";
import { noteOfAnswer, type AnswerNote, type AnswerNotes } from "../../jobs/submission/answer-notes";
import { notComparedCount, RESULT_VIEW_TEXT, resultView, type RecordView } from "../../jobs/submission/result-view";
import { ClientAgentPick } from "./ClientAgentPick";
import { BeforeAfter, StepCard } from "./StepParts";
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
  periodLine,
  ATTACH_EDITED_TEXT,
  POSTMAN_NOTE_TEXT,
  postmanLines,
  purposeText,
  QUOTE_PROPOSAL_VIEW_TEXT,
  RENEWAL_VIEW_TEXT,
  SOURCE_LABEL,
  stepBoxes,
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

// Slice 19 Task 13: each step shows what is there before and after in two boxes, and one switch. After the write, the result has a
// banner and a card for each step.

// An answer of the request, as Assist sends it. An empty answer has a word, because it takes off a tick of the case or of the
// default.
const sentCell = (value: string | undefined) => (value === "" ? EMPTY : value);

// The question of an answer: its text, its form name, and the words of the submission that gave the value.
function QuestionCell({ name, note }: { name: string; note: AnswerNote }) {
  return (
    <div className="answer-cell">
      {note.title !== null && note.title !== name && <span className="answer-cell__title">{note.title}</span>}
      <code className="step-diff__path">{name}</code>
      {note.quotes.map((quote) => (
        <p key={quote} className="fact-row__quote">
          <q>{quote}</q>
        </p>
      ))}
    </div>
  );
}

type AnswersTableProps = { label: string; beforeHead: string; before: (name: string) => string; after: Readonly<Record<string, AfterAnswer>>; notes: AnswerNotes };

function AnswersTable({ label, beforeHead, before, after, notes }: AnswersTableProps) {
  return (
    <div className="step-diff__scroll" role="region" aria-label={label} tabIndex={0} data-clarity-mask="true">
      <table className="step-diff step-diff--wide" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Question</th>
            <th scope="col">{beforeHead}</th>
            <th scope="col">After</th>
            <th scope="col">From</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(after).map(([name, answer]) => (
            <tr key={name}>
              <td>
                <QuestionCell name={name} note={noteOfAnswer(notes, name, answer.source)} />
              </td>
              <td className="step-diff__value">{before(name)}</td>
              <td className="step-diff__value">{sentCell(answer.value)}</td>
              <td>{SOURCE_LABEL[answer.source]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LandsOn({ step, children }: { step: Step; children: ReactNode }) {
  return (
    <div className="step-row__lands">
      <span className="step-row__lands-label">{QUOTE_PROPOSAL_VIEW_TEXT.landsOn}</span>
      <EnvTag environment={step.destination.environment} />
      <span>{children}</span>
    </div>
  );
}

type StepRowProps = { step: Step; result: StepResult | undefined; write: QuoteWrite };

function QuoteStepRow({ step, result, write }: StepRowProps) {
  const { before, after, answerCount } = valuesOf(step);
  const count = Object.keys(after).length;
  return (
    <StepCard step={step} label={QUOTE_PROPOSAL_VIEW_TEXT.label} included locked={write.confirmed} result={result}>
      <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.quoteSummary(answerCount)}</p>
      <LandsOn step={step}>{QUOTE_PROPOSAL_VIEW_TEXT.newCase}</LandsOn>
      <BeforeAfter boxes={stepBoxes(step, write)} />
      {count > 0 && (
        <details className="quote-step__answers">
          <summary>{QUOTE_PROPOSAL_VIEW_TEXT.showAnswers(count)}</summary>
          <AnswersTable label={QUOTE_PROPOSAL_VIEW_TEXT.answersTable} beforeHead="Before, the default" before={(name) => beforeText(before[name])} after={after} notes={write.facts.notes} />
        </details>
      )}
    </StepCard>
  );
}

// The step of an adjustment or a renewal: only the answers that change, with before from the case. An adjustment has
// a date control for the effective date. A renewal has a note on its start date.
function CaseStepRow({ step, result, write }: StepRowProps) {
  const dateId = useId();
  const renewal = step.operation === "quote.renew";
  const text = renewal ? RENEWAL_VIEW_TEXT : ADJUSTMENT_VIEW_TEXT;
  const { before, after, names, caseRecordId, expiry } = caseValuesOf(step);
  const { note, backNote } = dateNotes(step, write);
  const period = periodLine(write.facts.period, write.effectiveDate);
  return (
    <StepCard step={step} label={text.label} included locked={write.confirmed} result={result}>
      <p className="proposal-part__text">{text.summary(names.length)}</p>
      {/* With no case id or record id, the line does not show. */}
      {write.caseId !== undefined && caseRecordId !== null && <LandsOn step={step}>{text.landsOn(write.caseId, caseRecordId)}</LandsOn>}
      {renewal ? (
        <p className="proposal-part__text">{RENEWAL_VIEW_TEXT.start}</p>
      ) : (
        <div className="adjustment-date">
          <label htmlFor={dateId} className="manual-form__heading">
            {ADJUSTMENT_VIEW_TEXT.date}
          </label>{" "}
          <input id={dateId} type="date" value={write.effectiveDate} disabled={write.confirmed} onChange={(event) => write.setEffectiveDate(event.target.value)} />
          <p className="proposal-part__text">{note}</p>
          <p className={period.isOutside ? "proposal-part__text adjustment-date__outside" : "proposal-part__text"} role="status" aria-label={ADJUSTMENT_VIEW_TEXT.periodLabel}>
            {period.isOutside && <WarningIcon />}
            <span>{period.text}</span>
          </p>
          {write.effectiveFromFact && backNote !== null && <p className="proposal-part__text">{backNote}</p>}
          {expiry !== undefined && <p className="proposal-part__text">{expiry}</p>}
        </div>
      )}
      <BeforeAfter boxes={stepBoxes(step, write)} />
      {names.length > 0 && (
        <AnswersTable
          label={ADJUSTMENT_VIEW_TEXT.answersTable}
          beforeHead={ADJUSTMENT_VIEW_TEXT.before}
          before={(name) => before[name]?.value ?? ADJUSTMENT_VIEW_TEXT.noAnswer}
          after={after}
          notes={write.facts.notes}
        />
      )}
    </StepCard>
  );
}

const stateClass = (state: StepResult["state"]) => `state-label state-label--${state.replace(" ", "-")}`;

// The head of a result card: the step, its state, and the facts of the record as chips.
function ResultHead({ step, label, chips = [] }: { step: StepResult; label: string; chips?: readonly string[] }) {
  return (
    <div className="quote-result__head">
      <span className="step-row__n">{step.n}</span>
      <span className="step-row__label">{label}</span>
      <span className={stateClass(step.state)}>{RESULT_LABEL[step.state]}</span>
      {chips.map((chip) => (
        <span key={chip} className="fact-chip">
          {chip}
        </span>
      ))}
    </div>
  );
}

function recordChips(record: RecordView): string[] {
  return [record.status, record.mark, record.premium];
}

// The answers that Assist sent, beside those that the new record holds.
function AnswersReadBack({ write }: { write: QuoteWrite }) {
  const { progress, proposal } = write;
  if (progress?.kind !== "finished" || proposal === null) return null;
  const { readBack } = progress.run.result;
  if (readBack.length === 0) return null;
  const others = notComparedCount(write);
  return (
    <div className="quote-result__answers">
      <ReadBackTable
        label={QUOTE_PROPOSAL_VIEW_TEXT.readBack}
        heads={["Question", "Answer sent", "Answer stored"]}
        one="answer that matches"
        many="answers that match"
        rows={readBack.map(({ field, intended, readBack: stored, matches }) => ({
          item: <QuestionCell name={field} note={{ ...noteOfAnswer(write.facts.notes, field, undefined), quotes: [] }} />,
          sent: plainCell(intended),
          stored: plainCell(stored),
          matches,
        }))}
      />
      {others > 0 && <p className="proposal-part__text">{RESULT_VIEW_TEXT.notCompared(others)}</p>}
    </div>
  );
}

function QuoteResultView({ write, onOpenCase }: { write: QuoteWrite; onOpenCase: ((caseId: number) => void) | undefined }) {
  const { progress, detail, signOff, proposal } = write;
  if (progress?.kind === "running") return <WorkingLine text={purposeText(write).running} live={false} className="proposal-part__text" />;
  const view = resultView(write);
  if (view === null || proposal === null) return <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.notRun}</p>;
  const { banner, record, step, lines, platform } = view;
  return (
    <div role="group" aria-label={view.label} className="quote-result" data-clarity-mask="true">
      <Banner kind={banner.tone} message={banner.text} />
      {/* The case id is the main thing, because a person can search for it. A record id finds no case. */}
      {record !== null && (
        <div role="group" aria-label={RESULT_VIEW_TEXT.place} className="quote-result__card quote-result__case">
          <div className="quote-result__head">
            <strong className="quote-result__case-id">{RESULT_VIEW_TEXT.caseName(record.caseId)}</strong>
            {onOpenCase !== undefined && (
              <button type="button" className="small-button" onClick={() => onOpenCase(record.caseId)}>
                {RESULT_VIEW_TEXT.openCase(record.caseId)}
              </button>
            )}
          </div>
          <p className="proposal-part__text">{RESULT_VIEW_TEXT.recordId(record.caseRecordId)}</p>
        </div>
      )}
      {signOff !== null && <p className="proposal-part__text">{RESULT_VIEW_TEXT.signOff(signOff.by, formatTime(signOff.at), proposal.environment, changeCount(write), proposal.change.steps.length)}</p>}
      <div className="quote-result__card">
        <ResultHead step={step} label={purposeText(write).label} chips={record === null ? [] : recordChips(record)} />
        {platform.length > 0 && (
          <ul className="quote-result__errors" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.errors}>
            {platform.map((message, index) => (
              <li key={index} className="quote-result__message">
                <span className="quote-result__message-title">{RESULT_VIEW_TEXT.platform(index + 1, platform.length)}</span>
                <span>{message}</span>
              </li>
            ))}
          </ul>
        )}
        {detail?.referrals !== undefined && <HeldReasons referrals={detail.referrals} />}
        {lines.map((line) => (
          <p key={line} className="proposal-part__text">
            {line}
          </p>
        ))}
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
        <AnswersReadBack write={write} />
        {record !== null && <p className="proposal-part__text">{QUOTE_PROPOSAL_VIEW_TEXT.documents}</p>}
      </div>
    </div>
  );
}

function AttachStepRow({ step, result, write }: StepRowProps) {
  const locked = write.confirmed;
  return (
    <StepCard step={step} label={QUOTE_PROPOSAL_VIEW_TEXT.attachLabel} included={write.attachIncluded} locked={locked} result={result} onChange={write.setAttachIncluded}>
      <p className="proposal-part__text">{purposeText(write).attachSummary}</p>
      {write.isFromCleanCopy && <p className="proposal-part__text">{CLEAN_TEXT.attach}</p>}
      {write.isFromEdits && <p className="proposal-part__text">{ATTACH_EDITED_TEXT}</p>}
      <LandsOn step={step}>{QUOTE_PROPOSAL_VIEW_TEXT.newRecord}</LandsOn>
      <BeforeAfter boxes={stepBoxes(step, write)} />
      {step.dependsOn && step.dependsOn.length > 0 && (
        <>
          <p className="step-row__depends">{QUOTE_PROPOSAL_VIEW_TEXT.dependsOn(step.dependsOn[0]!)}</p>
          <p className="proposal-part__text">{purposeText(write).runsAfter}</p>
        </>
      )}
      <label className="step-row__include step-row__include--start">
        <input type="checkbox" checked={write.visible} disabled={locked} onChange={(event) => write.setVisible(event.target.checked)} /> {QUOTE_PROPOSAL_VIEW_TEXT.visible}
      </label>
    </StepCard>
  );
}

// The result of step 2, apart from the quote result. The text is Assist's own, from attach-step.ts.
function AttachResultView({ write }: { write: QuoteWrite }) {
  const { progress } = write;
  if (progress?.kind !== "finished") return null;
  const step = progress.run.result.steps.find((result) => result.n === 2);
  if (step === undefined) return null;
  return (
    <div role="group" aria-label={QUOTE_PROPOSAL_VIEW_TEXT.attachResult} className="quote-result__card" data-clarity-mask="true">
      <ResultHead step={step} label={QUOTE_PROPOSAL_VIEW_TEXT.attachLabel} />
      {messageLines(step).map((line, index) => (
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
  const resultOf = ({ n }: Step) => results.find((result) => result.n === n);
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
              <CaseStepRow step={step} result={resultOf(step)} write={write} />
            ) : (
              <QuoteStepRow step={step} result={resultOf(step)} write={write} />
            )}
            {attach !== undefined && <AttachStepRow step={attach} result={resultOf(attach)} write={write} />}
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

type QuoteResultPartProps = {
  write: QuoteWrite;
  // The title gets the focus when the write ends.
  titleRef?: Ref<HTMLHeadingElement>;
  // Opens the case of the record. The person presses the button.
  onOpenCase?: ((caseId: number) => void) | undefined;
};

export function QuoteResultPart({ write, titleRef, onOpenCase }: QuoteResultPartProps) {
  return (
    <Part n={4} title="Result" subtitle="what happened" titleRef={titleRef}>
      <QuoteResultView write={write} onOpenCase={onOpenCase} />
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
