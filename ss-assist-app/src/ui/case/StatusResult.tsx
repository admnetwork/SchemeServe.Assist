import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { WarningIcon } from "../icons";
import { formatTime } from "../parts/SourceRow";
import { plural } from "../text";
import type { StatusRunDetail } from "../../jobs/case/status-step";
import { referralsNotShown } from "../../jobs/case/useOpenCase";

// The result of a status change in part 4, artboards C06 (done) and C07 (held). The values come from the record read
// before the change and the record read again after it, never from the reply alone or from model text.
// The referral reasons stay in memory. They never go to the Worker or to browser storage.

export const STATUS_RESULT_TEXT = {
  before: "Before the change",
  beforeAt: (time: string) => `Before, read at ${time}`,
  notSent: "Assist did not send the change, so it did not read the record again.",
  readAgain: (time: string) => `After, read again at ${time}`,
  notReadAgain: "Assist could not read the record again.",
  asked: "Status asked for:",
  reasons: "Referral reasons on the record",
  reasonsNotRead: "Assist could not read the referral reasons of the record again.",
  noReason: "No reason text",
  historyOnly: (records: number) => `History read again: ${plural(records, "record", "records")}. The history before the change was not read.`,
  history: (records: number) => `History read again: ${plural(records, "record", "records")}, no new record since the change.`,
  newRecords: (records: number, ids: readonly number[]) =>
    `History read again: ${plural(records, "record", "records")}. New since the change: ${ids.join(", ")}.`,
  documents: "Assist cannot read which documents and emails the platform produced. Check the case screen.",
  // The note of C07 for a held result.
  documentsHeld: "A referred case normally sends nothing. Assist cannot read what was produced.",
} as const;

function StatusFields({ status, referred }: { status: string; referred: boolean }) {
  return (
    <dl className="status-result__fields">
      <dt>Status:</dt>
      <dd>{status}</dd>
      <dt>Referred:</dt>
      <dd>{referred ? "Yes" : "No"}</dd>
    </dl>
  );
}

// The reasons of a held record: the readable reasons, or the authority-level words, and the items Assist cannot show.
export function HeldReasons({ referrals }: { referrals: NonNullable<StatusRunDetail["referrals"]> }) {
  const reasons = referrals.ok ? referrals.reasons : null;
  const notShown = referrals.ok ? referralsNotShown(referrals.parsed) : null;
  return (
    <div role="group" aria-label={STATUS_RESULT_TEXT.reasons} className="status-result__reasons">
      <p className="status-result__title">
        {STATUS_RESULT_TEXT.reasons}{" "}
        {reasons?.kind === "reasons" && <span className="status-result__count">{plural(reasons.referrals.length, "reason", "reasons")}</span>}
      </p>
      {!referrals.ok && <p className="proposal-part__text">{STATUS_RESULT_TEXT.reasonsNotRead}</p>}
      {reasons?.kind === "reasons" && (
        <ul className="case-referrals__list">
          {reasons.referrals.map((item) => (
            <li key={item.referralId} className="case-referral">
              <span className="case-referral__icon">
                <WarningIcon />
              </span>
              <span className="case-referral__reason">{item.reason ?? STATUS_RESULT_TEXT.noReason}</span>
              <span className="find-case__label">authority level</span> <code className="find-case__value">{item.referralAuthLevel}</code>
            </li>
          ))}
        </ul>
      )}
      {reasons?.kind === "referred-no-readable-reason" && <p className="proposal-part__text">{REFERRED_NO_READABLE_REASON}</p>}
      {notShown !== null && <p className="proposal-part__text">{notShown}</p>}
    </div>
  );
}

export function StatusResult({ detail }: { detail: StatusRunDetail }) {
  const { result, before, after } = detail;
  const landed = result.kind === "done" || result.kind === "held";
  const { newRecords } = detail;
  return (
    <div className="status-result">
      <div className="status-result__pair">
        <div role="group" aria-label={STATUS_RESULT_TEXT.before} className="status-result__side">
          <p className="status-result__title">{before.readAt ? STATUS_RESULT_TEXT.beforeAt(formatTime(before.readAt)) : STATUS_RESULT_TEXT.before}</p>
          <StatusFields status={before.status} referred={before.referred} />
          {result.kind === "held" && (
            <dl className="status-result__fields">
              <dt>{STATUS_RESULT_TEXT.asked}</dt>
              <dd>{detail.target}</dd>
            </dl>
          )}
        </div>
        {after ? (
          <div role="group" aria-label="Read again" className="status-result__side">
            <p className="status-result__title">{STATUS_RESULT_TEXT.readAgain(formatTime(after.readAt))}</p>
            <StatusFields status={after.status} referred={after.referred} />
          </div>
        ) : (
          <p className="proposal-part__text">{detail.sent ? STATUS_RESULT_TEXT.notReadAgain : STATUS_RESULT_TEXT.notSent}</p>
        )}
      </div>
      {detail.referrals && <HeldReasons referrals={detail.referrals} />}
      {after && landed && (
        <p className="proposal-part__text">
          {newRecords === null
            ? STATUS_RESULT_TEXT.historyOnly(after.records)
            : newRecords.length > 0
              ? STATUS_RESULT_TEXT.newRecords(after.records, newRecords)
              : STATUS_RESULT_TEXT.history(after.records)}
        </p>
      )}
      {result.kind === "done" && <p className="status-result__note">{STATUS_RESULT_TEXT.documents}</p>}
      {result.kind === "held" && <p className="status-result__note">{STATUS_RESULT_TEXT.documentsHeld}</p>}
    </div>
  );
}
