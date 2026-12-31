import { useId } from "react";
import type { EnvironmentName } from "../../domain/environments";
import type { Proposal, Step, StepResult } from "../../domain/proposal";
import { backDate, type AfterAnswer, type BeforeAnswer } from "../../domain/quote/quote-proposal";
import { localDate } from "../../domain/quote/quote-answers";
import { PROPOSED_CLIENT_TEXT } from "../../domain/quote/proposed-client";
import { validateProposal } from "../../domain/validate-proposal";
import { HeldReasons } from "../case/StatusResult";
import { EnvTag } from "../EnvTag";
import { ConfirmBox, type ConfirmState } from "../parts/ConfirmBox";
import { IssueRow } from "../parts/IssueRow";
import { EMAIL_OPERATIONS, NO_APPLY, Part } from "../Proposal";
import { SAVE_TEXT } from "../save-step";
import { RESULT_LABEL } from "../SchemeEditParts";
import { plainCell } from "../plain-read-back";
import { EMPTY } from "../plain-values";
import { plural } from "../text";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { ClientAgentPick } from "./ClientAgentPick";
import type { QuoteWrite } from "../../jobs/submission/useQuoteWrite";
import { WorkingLine } from "../parts/WorkingLine";

// Parts 3 and 4 of a submission for new business, artboards S06 (the proposal), S08 (done), and S09 (held and failed).
// Step 2 attaches the submission to the new case (slice 5 Task 15). It has an include box and a visible box, and both
// lock after Confirm. Its result shows apart from the quote result, as artboard S08 shows.
// The proposal shows only with the check Valid for the current body. Before and after come from the record values of
// the step: the default from :initialise and the value of the draft. Text from Core shows as plain text only.
// Slice 5 Task 16, artboard S10: for an adjustment, step 1 shows only the answers that change, with before from the
// latest record of the case, and a date control for the effective date. It has no client or agent pick.
// Slice 5 Task 17: a renewal shows the same step with no date control. Core starts the renewal on the renewal date of
// the case (QA/BLL/CaseRecordCreationService.cs:421).

export const QUOTE_PROPOSAL_VIEW_TEXT = {
  waiting: "The proposal shows here when the check is Valid.",
  outdated: "The scheme changed after the check",
  steps: "Write steps",
  quoteSummary: (count: number) => `New business quote with ${plural(count, "answer", "answers")}`,
  landsOn: "Lands on",
  newCase: "A new case of the scheme",
  noCase: "No case yet.",
  fromDraft: (count: number) => `From the submission and your decisions: ${plural(count, "answer", "answers")}`,
  // A form with no submission (slice 13 Task 47).
  fromAnswers: (count: number) => `From your answers: ${plural(count, "answer", "answers")}`,
  atDefault: (count: number) => `Left at the scheme default: ${plural(count, "answer", "answers")}`,
  showAnswers: (count: number) => `Show the ${plural(count, "answer", "answers")} of the draft, each with its default and its value`,
  answersTable: "Answers of the draft",
  coverDates: "Cover dates sent in the request:",
  inception: "inception",
  expiry: "expiry",
  confirmText: (environment: EnvironmentName, attach: boolean) =>
    `Creates 1 new business quote on ${environment}${attach ? ", then attaches 1 file to it" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the quote.`,
  attachSummary: "The submission, to the new case",
  newRecord: "The new case record from step 1",
  noFile: "Before: no file on the case.",
  file: "File",
  size: "Size",
  dependsOn: (n: number) => `Depends on step ${n}`,
  runsAfter: "It runs when the quote is done or held, because the record exists in both cases.",
  visible: "Visible to agents and clients",
  include: (n: number) => `Include step ${n}`,
  attachResult: "Attach result",
  result: "Quote result",
  notRun: "Not run",
  running: "Assist is making the quote.",
  premium: (amount: number, currency: string) => `Total premium ${amount.toFixed(2)} ${currency}`,
  premiumHidden: "Total premium not shown while the record is referred.",
  errors: "Errors from the platform",
  differences: "Read-back differences",
  documents: "Assist cannot read which documents and emails the platform produced. Check the case screen.",
  // Slice 5 Task 24: on the result of a quote request.
  runAgain: "Run again",
  runAgainHint: "Run again sends the same answers again. It reads the scheme defaults again and runs the check. Assist writes nothing until you confirm again. Each run with no client picked makes a new client.",
} as const;

export const ADJUSTMENT_VIEW_TEXT = {
  label: "Create the adjustment",
  summary: (count: number) => `Adjustment with ${plural(count, "changed answer", "changed answers")}. Every other answer stays as it is on the case.`,
  landsOn: (caseId: number, caseRecordId: number) => `Case ${caseId}: a new record, from the latest record ${caseRecordId}`,
  date: "Effective date",
  fromFact: "From the submission.",
  setByYou: "Set by you.",
  noDate: "No date in the submission. With no date, the platform uses today once the cover has started, or else the start of the cover.",
  // Quote request plan Task 25: the ExpiryDate of an adjustment body, with the expiry of the latest record before it.
  expiry: (date: string, before: string | null) =>
    `Expiry date: ${before === null ? "not on the case" : `${before} on the case`}, ${date} from the quote request. The platform sets it on the new record.`,
  // Task 25 review: an effective date from the submission that the platform may use to back-date the adjustment.
  beforeToday: "This date is before today. If the scheme allows back-dating, SchemeServe rates the adjustment from this date.",
  notAfterStart: (start: string) =>
    `This date is on or before ${start}, the start of the latest record. If the scheme allows back-dating, SchemeServe rates the adjustment from this date.`,
  answersTable: "Answers that change",
  before: "Before, from the case",
  noAnswer: "No answer on the case",
  confirmText: (caseId: number | undefined, environment: EnvironmentName, attach: boolean) =>
    `Creates 1 adjustment of ${caseId === undefined ? "the open case" : `case ${caseId}`} on ${environment}${attach ? ", then attaches 1 file to its new record" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the adjustment.`,
  attachSummary: "The submission, to the new record of the adjustment",
  runsAfter: "It runs when the adjustment is done or held, because the new record exists in both cases.",
  result: "Adjustment result",
  running: "Assist is making the adjustment.",
} as const;

export const RENEWAL_VIEW_TEXT = {
  label: "Create the renewal",
  summary: (count: number) => `Renewal with ${plural(count, "changed answer", "changed answers")}. Every other answer stays as it is on the case.`,
  landsOn: (caseId: number, caseRecordId: number) => `Case ${caseId}: a new record, from the latest record ${caseRecordId}`,
  start: "The platform starts the renewal on the renewal date of the case.",
  confirmText: (caseId: number | undefined, environment: EnvironmentName, attach: boolean) =>
    `Creates 1 renewal of ${caseId === undefined ? "the open case" : `case ${caseId}`} on ${environment}${attach ? ", then attaches 1 file to its new record" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the renewal.`,
  attachSummary: "The submission, to the new record of the renewal",
  runsAfter: "It runs when the renewal is done or held, because the new record exists in both cases.",
  result: "Renewal result",
  running: "Assist is making the renewal.",
} as const;

// An answer of the request, as Assist sends it. An empty answer has a word, because it takes off a tick of the case or of the
// default.
const sentCell = (value: string | undefined) => (value === "" ? EMPTY : value);

// The texts that differ by purpose.
function purposeText(write: QuoteWrite) {
  if (write.purpose === "renewal") return RENEWAL_VIEW_TEXT;
  if (write.purpose === "adjustment") return ADJUSTMENT_VIEW_TEXT;
  return QUOTE_PROPOSAL_VIEW_TEXT;
}

const SOURCE_LABEL: Readonly<Record<AfterAnswer["source"], string>> = {
  default: "Default",
  fact: "Submission",
  clef: "Clef",
  person: "You",
  case: "Case",
  derived: "Worked out by code",
  convention: "Scheme convention",
  request: "Request",
};

function beforeText(before: BeforeAnswer | undefined): string {
  if (before === undefined || before.kind === "none" || before.value === null) return "No default";
  if (before.kind === "token") return `${before.value} (date token, sent as the date of today)`;
  if (before.kind === "placeholder") return `${before.value} (placeholder, not sent)`;
  return before.value;
}

type StepValues = { before: Record<string, BeforeAnswer>; after: Record<string, AfterAnswer>; answerCount: number; inceptionDate?: string; expiryDate?: string };

function valuesOf(step: Step): StepValues {
  const before = (step.before?.answers ?? {}) as Record<string, BeforeAnswer>;
  const after = (step.after?.answers ?? {}) as Record<string, AfterAnswer>;
  const answerCount = typeof step.after?.answerCount === "number" ? step.after.answerCount : 0;
  const values: StepValues = { before, after, answerCount };
  if (typeof step.after?.inceptionDate === "string") values.inceptionDate = step.after.inceptionDate;
  if (typeof step.after?.expiryDate === "string") values.expiryDate = step.after.expiryDate;
  return values;
}

type StateLabel = { label: string; kind: string };

// "Included" or "Left out" before Confirm, and the result of the step after it.
function stateOf(result: StepResult | undefined, included: boolean): StateLabel {
  if (result) return { label: RESULT_LABEL[result.state], kind: result.state.replace(" ", "-") };
  return included ? { label: "Included", kind: "included" } : { label: "Left out", kind: "left-out" };
}

// A size in bytes, or in KB from 1 KB, rounded up.
function sizeText(bytes: number): string {
  return bytes < 1024 ? `${plural(bytes, "byte", "bytes")}` : `${Math.ceil(bytes / 1024)} KB`;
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
  const before = (step.before?.answers ?? {}) as Record<string, { value: string | null }>;
  const after = (step.after?.answers ?? {}) as Record<string, AfterAnswer>;
  const caseRecordId = typeof step.before?.caseRecordId === "number" ? step.before.caseRecordId : null;
  const names = Object.keys(after);
  let note: string = ADJUSTMENT_VIEW_TEXT.noDate;
  if (write.effectiveFromFact) note = ADJUSTMENT_VIEW_TEXT.fromFact;
  else if (write.effectiveDate !== "") note = ADJUSTMENT_VIEW_TEXT.setByYou;
  const start = typeof step.before?.inceptionDate === "string" ? step.before.inceptionDate : null;
  const back = backDate(write.effectiveDate, start, localDate(new Date()));
  const backNote = back === "not-after-start" && start !== null ? ADJUSTMENT_VIEW_TEXT.notAfterStart(start) : back === "before-today" ? ADJUSTMENT_VIEW_TEXT.beforeToday : null;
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
          {typeof step.after?.expiryDate === "string" && (
            <p className="proposal-part__text">{ADJUSTMENT_VIEW_TEXT.expiry(step.after.expiryDate, typeof step.before?.expiryDate === "string" ? step.before.expiryDate : null)}</p>
          )}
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
  const lines = step.message ? step.message.split("\n") : [];
  const result = detail?.result;
  const record = result && (result.kind === "done" || result.kind === "held") ? result.record : null;
  const hidePremium = record !== null && (record.referred || record.recordStatus === "Declined");
  const rows = progress.run.result.readBack;
  return (
    <div role="group" aria-label={purposeText(write).result} className="quote-result">
      <p className={`step-result__state step-result__state--${step.state.replace(" ", "-")}`}>{RESULT_LABEL[step.state]}</p>
      {lines.map((line, index) => (
        <p key={index} className="proposal-part__text">
          {line}
        </p>
      ))}
      {record !== null && (
        <p className="proposal-part__text">
          {hidePremium ? QUOTE_PROPOSAL_VIEW_TEXT.premiumHidden : QUOTE_PROPOSAL_VIEW_TEXT.premium(record.totalPremium, record.currency)}
        </p>
      )}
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
  const lines = step.message ? step.message.split("\n") : [];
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

// The Confirm box state, as ProposalView works it out: validate first, then the run, then the wait.
function confirmState(proposal: Proposal, write: QuoteWrite): ConfirmState {
  if (write.progress !== undefined) return { kind: "confirmed" };
  const issues = validateProposal(proposal, { readOnly: !write.writable });
  const blocking = issues.find((issue) => issue.blocking);
  if (blocking) return { kind: "blocked", reason: blocking.title };
  if (issues.length > 0 || proposal.change.steps.length === 0) return { kind: "blocked", reason: NO_APPLY };
  if (write.outdated) return { kind: "blocked", reason: QUOTE_PROPOSAL_VIEW_TEXT.outdated };
  if (write.running) return { kind: "blocked", reason: SAVE_TEXT.wait };
  return { kind: "enabled", onConfirm: write.confirm };
}

// The differences from a Postman call (slice 5 spec, "Differences from a Postman call"). The proposal of a quote request
// shows them once.
export const POSTMAN_NOTE_TEXT = {
  label: "Differences from a Postman call",
  lines: [
    "Assist sends the scheme defaults for the questions that the body does not answer. A date token such as Today goes out as a date. A placeholder such as - Select - is left out. Postman sends only the body. Core falls back to the default in both cases, so the result is expected to be the same. A rule that reads a placeholder may differ.",
    "Assist sends _Row#<n> names only. Core drops _Row<n> cells on the write.",
    "Assist leaves out an answer whose question is out of play. Postman sends it.",
  ],
  // An adjustment or a renewal body (quote request plan Task 25). The first line replaces the first line above.
  caseFirst:
    "Assist sends only the answers that differ from the latest record of the case. Postman sends every answer of the body. SchemeServe takes each answer that is not sent from the latest record, so the answers are expected to be the same.",
  // Task 25 review: Core sets the start from an inception date answer only when it gets one (CaseRecordCreationService.cs:522-524).
  caseDate:
    "An answer that equals the latest record is not sent, for example the answer of an inception date question. SchemeServe can then use a different start date than for a Postman call, and the premium can differ.",
} as const;

function PostmanNote({ forCase }: { forCase: boolean }) {
  const lines = forCase ? [POSTMAN_NOTE_TEXT.caseFirst, POSTMAN_NOTE_TEXT.caseDate, ...POSTMAN_NOTE_TEXT.lines.slice(1)] : POSTMAN_NOTE_TEXT.lines;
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

// Part 3, Change. In a read-only session, the caller does not show it. postmanNote is true for a quote
// request.
export function QuoteChange({ write, postmanNote = false }: { write: QuoteWrite; postmanNote?: boolean }) {
  const { proposal } = write;
  const step = proposal?.change.steps[0];
  const attach = proposal?.change.steps.find((entry) => entry.operation === "case.attach-file");
  const results = write.progress?.kind === "finished" ? write.progress.run.result.steps : [];
  const issues = proposal ? validateProposal(proposal, { readOnly: !write.writable }) : [];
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
            count={attachRuns ? 2 : 1}
            environment={proposal.environment}
            state={confirmState(proposal, write)}
            text={
              step.operation === "quote.renew"
                ? RENEWAL_VIEW_TEXT.confirmText(write.caseId, proposal.environment, attachRuns)
                : step.operation === "quote.adjust"
                  ? ADJUSTMENT_VIEW_TEXT.confirmText(write.caseId, proposal.environment, attachRuns)
                  : QUOTE_PROPOSAL_VIEW_TEXT.confirmText(proposal.environment, attachRuns)
            }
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
