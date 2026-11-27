import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { isReferred, recordText } from "../../domain/rule-test/case";
import { NothingRead } from "../EmptyPanels";
import { NotReadRow, SourceRow } from "../parts/SourceRow";
import { CaseAnswers } from "./CaseAnswers";
import type { CaseQuestions } from "./useCaseQuestions";
import {
  CASE_ANSWERS_SOURCE_ID,
  CASE_HISTORY_SOURCE_ID,
  CASE_RECORD_SOURCE_ID,
  CASE_REFERRALS_SOURCE_ID,
  referralsNotShown,
  type CaseReferrals,
  type OpenCase,
  type OpenCaseState,
} from "./useOpenCase";

// The open case in the Context panel and in the proposal column, from artboard C03.
// The case values show in the browser only. They come from React state, never from a Source record.

// The date part of an ISO date and time, such as "2026-01-01". Other text shows as it is.
// The case summary and the history rows both use it.
export function dateText(value: string | null): string {
  if (value === null) return "not known";
  return /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;
}

function ReferralLines({ referrals }: { referrals: CaseReferrals }) {
  const { reasons, parsed } = referrals;
  const notShown = referralsNotShown(parsed);
  return (
    <li className="source-row source-row--note case-referrals">
      {reasons.kind === "reasons" && (
        <ul className="case-referrals__list" aria-label="Referral reasons">
          {reasons.referrals.map((item) => (
            <li key={item.referralId} className="case-referrals__item">
              <span className="case-value">{item.reason ?? "No reason text"}</span>
              <span className="case-referrals__level">authority level {item.referralAuthLevel}</span>
            </li>
          ))}
        </ul>
      )}
      {reasons.kind === "referred-no-readable-reason" && <p>{REFERRED_NO_READABLE_REASON}</p>}
      {reasons.kind === "not-referred" && <p>Not referred.</p>}
      {notShown !== null && <p>{notShown}</p>}
    </li>
  );
}

function HistoryLines({ openCase }: { openCase: OpenCase }) {
  const items = openCase.history?.page?.items ?? [];
  if (items.length === 0) return null;
  // Only a whole history gives a latest record (history.ts). Without it, no row says "latest".
  const latestId = openCase.history?.latest?.caseRecordId ?? null;
  return (
    <li className="source-row source-row--note">
      <ul className="case-history" aria-label="Records of the case">
        {items.map((row) => (
          <li key={row.caseRecordId} className="case-history__row">
            <span className="mono">{row.caseRecordId}</span>
            <span>{row.type}</span>
            <span>{row.status}</span>
            <span>{row.referred ? "Referred" : "Not referred"}</span>
            {row.caseRecordId === latestId && <span className="case-history__latest">latest</span>}
            <span className="case-history__dates">
              <span className="case-history__label">inception</span>
              <span className="case-value">{dateText(row.inceptionDate)}</span>
              <span className="case-history__label">expiry</span>
              <span className="case-value">{dateText(row.expiryDate)}</span>
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

// Part 1 for the open case: the record, the history, the answers, and the referrals, each with its time and counts.
// The answers show in a table under their source, with the question text from questions.
export function CaseContext({ state, questions }: { state: OpenCaseState; questions: CaseQuestions }) {
  if (state.kind !== "open") return <NothingRead />;
  const { openCase } = state;
  const source = (id: string) => openCase.sources.find((item) => item.id === id);
  const record = source(CASE_RECORD_SOURCE_ID);
  const history = source(CASE_HISTORY_SOURCE_ID);
  const answers = source(CASE_ANSWERS_SOURCE_ID);
  const referrals = source(CASE_REFERRALS_SOURCE_ID);
  const setSource = questions.kind === "read" ? questions.source : null;
  return (
    <ul className="source-list" aria-label="Sources">
      {record && <SourceRow source={record} />}
      {history && <SourceRow source={history} />}
      {history && <HistoryLines openCase={openCase} />}
      {answers && <SourceRow source={answers} />}
      {answers && openCase.answers.ok && (
        <li className="source-row source-row--note">
          <CaseAnswers
            key={openCase.openId}
            answers={openCase.answers.answers}
            names={questions.kind === "read" ? questions.names : null}
            reading={questions.kind === "reading"}
          />
        </li>
      )}
      {setSource && <SourceRow source={setSource} />}
      {referrals && <SourceRow source={referrals} />}
      {referrals && openCase.referrals && <ReferralLines referrals={openCase.referrals} />}
      {openCase.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
      {questions.kind === "not-read" && <NotReadRow text={questions.text} />}
    </ul>
  );
}

// The proposal column for the open case when no proposal is open.
export function CaseColumn({ state }: { state: OpenCaseState }) {
  if (state.kind === "none") return <p className="panel__empty">No case is open.</p>;
  if (state.kind === "reading") {
    return (
      <article className="proposal">
        <header className="proposal__header">
          <h1 className="proposal__title" tabIndex={-1}>
            Opening case {state.caseId}
          </h1>
        </header>
        <p className="message__muted" aria-live="polite">
          Reading case {state.caseId}
        </p>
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
  const { openCase } = state;
  const { record } = openCase;
  const rows: [string, string][] = [
    ["case", String(openCase.caseId)],
    ["latest record", String(record.caseRecordId)],
    ["type", recordText(record, "Type") ?? "not known"],
    ["status", recordText(record, "Status") ?? "not known"],
    ["inception", dateText(recordText(record, "InceptionDate"))],
    ["expiry", dateText(recordText(record, "ExpiryDate"))],
  ];
  return (
    <article className="proposal">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Case {openCase.caseId}: no proposal open
        </h1>
      </header>
      <div role="group" aria-label="Latest record" className="case-summary">
        <span className="case-summary__mark">{isReferred(record) ? "Referred" : "Not referred"}</span>
        <dl className="case-summary__fields">
          {rows.map(([label, value]) => (
            <div key={label} className="case-summary__field">
              <dt>{label}</dt>
              <dd className={label === "case" || label === "latest record" ? "mono" : "case-value"}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}
