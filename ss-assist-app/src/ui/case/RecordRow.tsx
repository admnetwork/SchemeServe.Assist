import type { CaseRecordRow } from "../../domain/case/record-list";
import { CopyIcon, WarningIcon } from "../icons";
import { amountText, findDateText } from "../../jobs/case/find-format";

// One case record row of the find panel, artboards C01 and C02. A pick opens the case.
// A row shows the client id, never a client name.
// Line 1: case, record, and client, then a spacer, then the referred mark and the status at the right end.
// Line 2: type, inception, and total premium, then a spacer, then the count of the records of this case at the right end.
// Each line wraps at a narrow width and keeps every field (artboard C10a).
// A space separates the fields in the text, so the text of a row reads as words.

export type RecordRowProps = {
  row: CaseRecordRow;
  // The count of the records of this case in the list.
  records: number;
  onOpenCase: (caseId: number) => void;
  // True when the record is on a scheme that is not open. The row then shows the scheme id.
  otherScheme?: boolean;
};

// A label and its value in mono, as in C01. The case view of C03 uses it too.
export function RecordField({ label, value }: { label: string; value: string }) {
  return (
    <span className="find-case__field">
      <span className="find-case__label">{label}</span> <code className="find-case__value">{value}</code>
    </span>
  );
}

export function RecordRow({ row, records, onOpenCase, otherScheme = false }: RecordRowProps) {
  return (
    <button
      type="button"
      className="find-case__pick"
      aria-label={`Open case ${row.caseId}, record ${row.caseRecordId}, ${row.status}${row.referred ? ", Referred" : ""}. Opens its latest record.`}
      onClick={() => onOpenCase(row.caseId)}
    >
      <span className="find-case__line">
        <RecordField label="case" value={String(row.caseId)} /> <RecordField label="record" value={String(row.caseRecordId)} />{" "}
        <RecordField label="client" value={String(row.clientId)} />{" "}
        {otherScheme && (
          <>
            <span className="find-case__other mono">on scheme {row.schemeId}</span>{" "}
          </>
        )}
        <span className="find-case__spacer" />
        {row.referred && (
          <>
            <span className="find-case__referred">
              <WarningIcon />
              Referred
            </span>{" "}
          </>
        )}
        <span className="find-case__tag">{row.status}</span>
      </span>
      <span className="find-case__line">
        <span className="find-case__tag">{row.type}</span> <RecordField label="inception" value={findDateText(row.inceptionDate)} />{" "}
        <RecordField label="total premium" value={amountText(row.totalPremium)} />
        <span className="find-case__spacer" />
        {records > 1 && (
          <span className="find-case__count-mark">
            {" "}
            <CopyIcon done={false} size={11} />
            {records} records of this case in the list
          </span>
        )}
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
