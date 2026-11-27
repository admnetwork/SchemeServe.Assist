import type { CaseRecordRow } from "../../domain/case/record-list";
import { dateText } from "./CaseContext";

// One case record row of the find panel. A pick opens the case.
// A row shows the client id, never a client name.

const premium = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type RecordRowProps = {
  row: CaseRecordRow;
  // The count of the records of this case in the list.
  records: number;
  onOpenCase: (caseId: number) => void;
  // True when the record is on a scheme that is not open. The row then shows the scheme id.
  otherScheme?: boolean;
};

export function RecordRow({ row, records, onOpenCase, otherScheme = false }: RecordRowProps) {
  return (
    <button
      type="button"
      className="find-case__pick"
      aria-label={`Open case ${row.caseId}. Opens its latest record.`}
      onClick={() => onOpenCase(row.caseId)}
    >
      <span className="find-case__line">
        <span className="mono">case {row.caseId}</span>
        <span className="mono">record {row.caseRecordId}</span>
        <span className="mono">client {row.clientId}</span>
        {otherScheme && <span className="find-case__other mono">on scheme {row.schemeId}</span>}
        {row.referred && <span className="find-case__referred">Referred</span>}
        <span className="case-value">{row.status}</span>
      </span>
      <span className="find-case__line">
        <span className="case-value">{row.type}</span>
        <span>
          <span className="find-case__label">inception </span>
          <span className="case-value">{dateText(row.inceptionDate)}</span>
        </span>
        <span>
          <span className="find-case__label">total premium </span>
          <span className="case-value">{premium.format(row.totalPremium)}</span>
        </span>
        {records > 1 && <span className="find-case__label">{records} records of this case in the list</span>}
      </span>
    </button>
  );
}

// The count of the records of each case in a list, so that a case with several records says so.
export function recordsPerCase(rows: readonly CaseRecordRow[]): Map<number, number> {
  const perCase = new Map<number, number>();
  for (const row of rows) perCase.set(row.caseId, (perCase.get(row.caseId) ?? 0) + 1);
  return perCase;
}
