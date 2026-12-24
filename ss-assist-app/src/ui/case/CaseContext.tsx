import { useId, type ReactNode } from "react";
import { tableCellCount } from "../../domain/case/answers";
import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import type { CaseRecordRow } from "../../domain/case/record-list";
import { isReferred, recordText, type CaseRecord } from "../../domain/rule-test/case";
import { NothingRead } from "../EmptyPanels";
import { CaseMarkIcon, FindTabIcon, WarningIcon } from "../icons";
import { Banner } from "../parts/Banner";
import { formatSize } from "../parts/SourceRow";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { CaseAnswers } from "./CaseAnswers";
import { CaseDocumentsRow } from "./CaseDocumentsRow";
import { CaseSourceRow } from "./CaseSourceRow";
import { amountText, countText, findDateText } from "./find-format";
import { RecordField } from "./RecordRow";
import type { CaseQuestions } from "./useCaseQuestions";
import {
  CASE_ANSWERS_SOURCE_ID,
  CASE_CLIENT_SOURCE_ID,
  CASE_HISTORY_SOURCE_ID,
  CASE_RECORD_SOURCE_ID,
  CASE_REFERRALS_SOURCE_ID,
  referralsNotShown,
  type CaseReferrals,
  type OpenCase,
  type OpenCaseState,
} from "./useOpenCase";
import { WorkingLine } from "../parts/WorkingLine";

// The open case in the Context panel and in the proposal column, from artboard C03, and C09 in a read-only session.
// The case values and the client name show in the browser only. They come from React state, never from a Source record.
// The dates show as dd/mm/yyyy and the amounts as 1,234.56, as in the find panel (find-format.ts).

export const CASE_TEXT = {
  noProposal: "No proposal is open. The case is shown in full in Context, on the left.",
  testRules: "Test the rules on this case",
  findAnother: "Find another case",
  latest: "latest: a status change acts on this record",
  nameNotRead: "name not read",
  noName: "no name on the client record",
  testRulesOff: "Opens when the scheme of the case is open.",
  liveBanner: "Live is read only. The case can be read here. Its status cannot be changed from Assist.",
  liveNote: "No status control on live. Open this case on an environment that can be written to.",
} as const;

// What Assist never reads for a case, as in C03. Context always lists them as not read. Slice 7 Task 21 removed the
// documents line: the card "Documents on the case" lists them on Show.
export const CASE_NOT_READ = ["Notes and diary entries on the case not read."] as const;

// The question set source of the answers, when Assist read one for this case.
function setSourceOf(questions: CaseQuestions) {
  return questions.kind === "read" ? questions.source : null;
}

// The count of the sources that Context lists for the open case. The loop strip says "<n> sources read".
export function caseSourceCount(openCase: OpenCase, questions: CaseQuestions): number {
  return openCase.sources.length + (setSourceOf(questions) ? 1 : 0);
}

function typeOf(record: CaseRecord): string {
  return recordText(record, "Type") ?? "not known";
}

function statusOf(record: CaseRecord): string {
  return recordText(record, "Status") ?? "not known";
}

function premiumOf(record: CaseRecord): string {
  const value = record.values.TotalPremium;
  return typeof value === "number" && Number.isFinite(value) ? amountText(value) : "not known";
}

function ReferredMark() {
  return (
    <span className="find-case__referred">
      <WarningIcon />
      Referred
    </span>
  );
}

// The fields of the latest record in its source, as in C03. The names are the record field names.
function RecordFields({ openCase }: { openCase: OpenCase }) {
  const { record } = openCase;
  const rows: [string, string][] = [
    ["CaseId", String(openCase.caseId)],
    ["RecordId", String(record.caseRecordId)],
    ["Type", typeOf(record)],
    ["Status", statusOf(record)],
    ["InceptionDate", findDateText(recordText(record, "InceptionDate"))],
    ["ExpiryDate", findDateText(recordText(record, "ExpiryDate"))],
    ["TotalPremium", premiumOf(record)],
    ["Referred", isReferred(record) ? "Yes" : "No"],
  ];
  return (
    <div className="case-fields">
      {rows.map(([label, value]) => (
        <div key={label}>
          <span className="case-fields__label">{label}:</span> {value}
        </div>
      ))}
    </div>
  );
}

// One record of the history, as in C03. Line 1: the record id, the type and the status as tags, then the referred mark at
// the right. Line 2: the inception and expiry dates. The latest record says that a status change acts on it.
function HistoryRow({ row, latest }: { row: CaseRecordRow; latest: boolean }) {
  return (
    <li className={latest ? "case-history__row case-history__row--latest" : "case-history__row"}>
      <span className="find-case__line">
        <code className="find-case__value">{row.caseRecordId}</code> <span className="find-case__tag">{row.type}</span>{" "}
        <span className="find-case__tag">{row.status}</span>
        <span className="find-case__spacer" />
        {row.referred ? <ReferredMark /> : <span className="case-history__not-referred">Not referred</span>}
      </span>
      <span className="find-case__line">
        <RecordField label="inception" value={findDateText(row.inceptionDate)} /> <RecordField label="expiry" value={findDateText(row.expiryDate)} />
      </span>
      {latest && (
        <span className="case-history__latest">
          <CaseMarkIcon name="arrow" size={12} />
          {CASE_TEXT.latest}
        </span>
      )}
    </li>
  );
}

function HistoryRows({ openCase }: { openCase: OpenCase }) {
  const items = openCase.history?.page?.items ?? [];
  // Only a whole history gives a latest record (history.ts). Without it, no row says "latest".
  const latestId = openCase.history?.latest?.caseRecordId ?? null;
  return (
    <ul className="case-history" aria-label="Records of the case">
      {items.map((row) => (
        <HistoryRow key={row.caseRecordId} row={row} latest={row.caseRecordId === latestId} />
      ))}
    </ul>
  );
}

// The summary of the referrals source. It never says "no referrals" for a referred record (referrals.ts).
function referralsSummary({ reasons }: CaseReferrals): string {
  switch (reasons.kind) {
    case "reasons":
      return countText(reasons.referrals.length, "referral reason", "referral reasons");
    case "referred-no-readable-reason":
      return "Referred, no reason that Assist can read";
    case "not-read":
      return "Referral reasons not shown";
    case "not-referred":
      return "Not referred";
  }
}

// The body of the referrals source: one row for each reason with its authority level, as in C03.
function ReferralLines({ referrals }: { referrals: CaseReferrals }): ReactNode {
  const { reasons, parsed } = referrals;
  const notShown = referralsNotShown(parsed);
  if (reasons.kind === "not-referred" && notShown === null) return null;
  return (
    <div className="case-referrals">
      {reasons.kind === "reasons" && (
        <ul className="case-referrals__list" aria-label="Referral reasons">
          {reasons.referrals.map((item) => (
            <li key={item.referralId} className="case-referral">
              <span className="case-referral__icon">
                <WarningIcon />
              </span>
              <span className="case-referral__reason">{item.reason ?? "No reason text"}</span>
              <span className="find-case__label">authority level</span>{" "}
              <code className="find-case__value">{item.referralAuthLevel}</code>
            </li>
          ))}
        </ul>
      )}
      {reasons.kind === "referred-no-readable-reason" && <p>{REFERRED_NO_READABLE_REASON}</p>}
      {notShown !== null && <p>{notShown}</p>}
    </div>
  );
}

function answersSummary(openCase: OpenCase): string {
  if (!openCase.answers.ok) return "";
  const { answers } = openCase.answers;
  const cells = tableCellCount(answers);
  return `${countText(answers.length, "answer", "answers")}, ${cells === 1 ? "1 of them a table cell" : `${cells} of them table cells`}`;
}

// What Assist did not read, in one box, as in C03.
function NotReadBox({ lines }: { lines: readonly string[] }) {
  return (
    <li className="source-row source-row--not-read case-not-read">
      <span className="case-not-read__icon">
        <CaseMarkIcon name="not-read" size={16} />
      </span>
      <span className="case-not-read__text">
        <span className="case-not-read__title">Not read</span>
        <ul className="case-not-read__list">
          {lines.map((text, index) => (
            <li key={`${index}:${text}`}>{text}</li>
          ))}
        </ul>
      </span>
    </li>
  );
}

// Part 1 for the open case, as in C03: the latest record, the client, the history, the answers, the question set of the
// answers, and the referrals. Each source starts open. Then the card of the documents on the case (slice 7 Task 21),
// which reads nothing until Show. Then what was not read.
export function CaseContext({ state, questions }: { state: OpenCaseState; questions: CaseQuestions }) {
  if (state.kind !== "open") return <NothingRead />;
  const { openCase } = state;
  const { record, caseId } = openCase;
  const ids = `${caseId} / ${record.caseRecordId}`;
  const source = (id: string) => openCase.sources.find((item) => item.id === id);
  const recordSource = source(CASE_RECORD_SOURCE_ID);
  const client = source(CASE_CLIENT_SOURCE_ID);
  const history = source(CASE_HISTORY_SOURCE_ID);
  const answers = source(CASE_ANSWERS_SOURCE_ID);
  const referrals = source(CASE_REFERRALS_SOURCE_ID);
  const setSource = setSourceOf(questions);
  const historyCount = openCase.history?.page?.items.length ?? 0;
  const type = recordText(record, "Type");
  const notRead = [...openCase.notRead, ...(questions.kind === "not-read" ? [questions.text] : []), ...CASE_NOT_READ];
  return (
    <ul className="source-list" aria-label="Sources">
      {recordSource && (
        <CaseSourceRow title="Latest record" icon="record" source={recordSource} code={ids} summary={type ? `1 case record, ${type}` : "1 case record"}>
          <RecordFields openCase={openCase} />
        </CaseSourceRow>
      )}
      {client && openCase.client.clientId !== null && (
        <CaseSourceRow title="Client" icon="client" source={client} code={String(openCase.client.clientId)} summary="1 client, name only" />
      )}
      {history && (
        <CaseSourceRow
          title="History"
          icon="history"
          source={history}
          code={String(caseId)}
          summary={countText(historyCount, "record of the case", "records of the case")}
        >
          {historyCount > 0 && <HistoryRows openCase={openCase} />}
        </CaseSourceRow>
      )}
      {answers && openCase.answers.ok && (
        <CaseSourceRow title="Answers" icon="answers" source={answers} code={ids} summary={answersSummary(openCase)}>
          <CaseAnswers
            key={openCase.openId}
            answers={openCase.answers.answers}
            names={questions.kind === "read" ? questions.names : null}
            reading={questions.kind === "reading"}
          />
        </CaseSourceRow>
      )}
      {setSource && <CaseSourceRow title={setSource.name} icon="set" source={setSource} summary={formatSize(setSource.size)} />}
      {referrals && openCase.referrals && (
        <CaseSourceRow title="Referrals" icon="referrals" source={referrals} code={ids} summary={referralsSummary(openCase.referrals)}>
          <ReferralLines referrals={openCase.referrals} />
        </CaseSourceRow>
      )}
      {recordSource && <CaseDocumentsRow caseId={caseId} environment={recordSource.environment} />}
      <NotReadBox lines={notRead} />
    </ul>
  );
}

// The client name for line 1 of the summary. A client that Assist did not read shows its id and "name not read".
function ClientName({ openCase }: { openCase: OpenCase }) {
  const { client } = openCase;
  if (client.kind === "read" && client.name !== null) return <span className="case-summary__client">{client.name}</span>;
  return (
    <>
      <span className="case-summary__client">{client.clientId === null ? "Client not known" : `Client ${client.clientId}`}</span>{" "}
      <span className="case-summary__unread">{client.kind === "read" ? CASE_TEXT.noName : CASE_TEXT.nameNotRead}</span>
    </>
  );
}

export type CaseColumnProps = {
  state: OpenCaseState;
  questions: CaseQuestions;
  // True in a read-only session, which is the own login on live. Apply is then not available, and the place of
  // the status control says why (artboard C09).
  readOnly: boolean;
  // Opens the rules view on its Test tab with this case. Absent when the scheme of the case is not open yet.
  onTestRules?: () => void;
  onFindAnother: () => void;
  // The place of the status control of Task 10, between the summary and the two controls.
  statusControl?: ReactNode;
};

// The proposal column for the open case when no proposal is open, as in C03.
export function CaseColumn({ state, questions, readOnly, onTestRules, onFindAnother, statusControl }: CaseColumnProps) {
  if (state.kind === "none") return <p className="panel__empty">No case is open.</p>;
  if (state.kind === "reading") {
    return (
      <article className="proposal">
        <header className="proposal__header">
          <h1 className="proposal__title" tabIndex={-1}>
            Opening case {state.caseId}
          </h1>
        </header>
        <WorkingLine text={`Reading case ${state.caseId}`} />
      </article>
    );
  }
  if (state.kind === "failed") {
    return (
      <article className="proposal">
        <header className="proposal__header">
          <h1 className="proposal__title" tabIndex={-1}>
            Case {state.caseId} not opened
          </h1>
        </header>
        <p className="error" role="alert">
          {state.text}
        </p>
      </article>
    );
  }
  return <OpenCaseColumn openCase={state.openCase} questions={questions} readOnly={readOnly} onTestRules={onTestRules} onFindAnother={onFindAnother} statusControl={statusControl} />;
}

function OpenCaseColumn({
  openCase,
  questions,
  readOnly,
  onTestRules,
  onFindAnother,
  statusControl,
}: Omit<CaseColumnProps, "state"> & { openCase: OpenCase }) {
  const offId = useId();
  const { record } = openCase;
  const sources = caseSourceCount(openCase, questions);
  const stages: Stage[] = [
    { name: "Load", status: `${plural(sources, "source", "sources")} read`, done: sources > 0, current: false },
    { name: "Act", status: "no change asked for", done: false, current: false },
    { name: "Apply", status: readOnly ? "not available on live" : "nothing to apply", done: false, current: false },
  ];
  return (
    <article className="proposal case-view">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Case {openCase.caseId}: no proposal open
        </h1>
        <LoopStrip stages={stages} />
      </header>
      <div className="case-view__body">
        <div className="case-view__case">
          <div role="group" aria-label="Latest record" className="case-summary">
            <span className="find-case__line case-summary__first">
              <ClientName openCase={openCase} /> <RecordField label="case" value={String(openCase.caseId)} />{" "}
              <RecordField label="latest record" value={String(record.caseRecordId)} />
              <span className="find-case__spacer" />
              {isReferred(record) && <ReferredMark />}
            </span>
            <span className="find-case__line">
              <span className="find-case__tag">{typeOf(record)}</span> <span className="find-case__tag">{statusOf(record)}</span>{" "}
              <RecordField label="inception" value={findDateText(recordText(record, "InceptionDate"))} />{" "}
              <RecordField label="expiry" value={findDateText(recordText(record, "ExpiryDate"))} />{" "}
              <RecordField label="total premium" value={premiumOf(record)} />
            </span>
          </div>
          <div className="case-view__controls">
            {readOnly ? (
              <>
                <Banner kind="read-only" message={CASE_TEXT.liveBanner} />
                <p className="case-view__note">{CASE_TEXT.liveNote}</p>
              </>
            ) : (
              statusControl
            )}
            <div className="case-view__actions">
              <button
                type="button"
                className="case-view__action"
                onClick={onTestRules}
                disabled={!onTestRules}
                aria-describedby={onTestRules ? undefined : offId}
              >
                <CaseMarkIcon name="play" />
                {CASE_TEXT.testRules}
              </button>
              <button type="button" className="case-view__action" onClick={onFindAnother}>
                <FindTabIcon name="search" />
                {CASE_TEXT.findAnother}
              </button>
              {!onTestRules && (
                <span id={offId} className="case-view__off">
                  {CASE_TEXT.testRulesOff}
                </span>
              )}
            </div>
          </div>
          <p className="case-view__note">{CASE_TEXT.noProposal}</p>
        </div>
      </div>
    </article>
  );
}
