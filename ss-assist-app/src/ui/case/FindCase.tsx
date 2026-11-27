import { useId, useState, type FormEvent } from "react";
import { CASE_LIST_PAGE_SIZE, CASE_LIST_STATUSES, parseCaseId, type CaseListStatus } from "../../client/cases";
import type { CaseRecordRow } from "../../domain/case/record-list";
import { CASE_DATE_TYPES, CASE_TYPES, type CaseDateType, type CaseType } from "../../domain/case/statuses";
import { plural } from "../text";
import { dateText } from "./CaseContext";
import { unreadCount, type CaseListFilters, type CaseListState } from "./useCaseList";
import { OPEN_CASE_TEXT } from "./useOpenCase";

// The find panel, artboard C01 and the canvas note "findpanel". It takes the proposal column.
// Three tabs: the case records of the open scheme, the client name (slice 4 Task 5), and the case id.
// A row shows the client id, never a client name. The rows come from React state only.

type TabId = "scheme" | "client" | "case";

const TABS: { id: TabId; label: string; panel: string }[] = [
  { id: "scheme", label: "Cases of this scheme", panel: "Find in the cases of this scheme" },
  { id: "client", label: "Client name", panel: "Find by client name" },
  { id: "case", label: "Case id", panel: "Find by case id" },
];

const DATE_TYPE_LABELS: Record<CaseDateType, string> = {
  CreatedDate: "Created",
  ModifiedLastDate: "Last modified",
  InceptionDate: "Inception",
  RenewalDate: "Renewal due",
};

const TEXT = {
  noScheme: "Open a scheme to list its case records.",
  noClientSearch: "Assist cannot find a case by client name yet. Use the case id, or the list of this scheme.",
  reading: "Reading the case records",
  readingNext: "Reading the next 100",
  none: "No case records match the filters.",
  oneRow: "One row is one record, so a case with several records shows more than once.",
} as const;

const premium = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type FindCaseProps = {
  // The open scheme, if any.
  scheme?: { schemeId: number; name: string };
  filters: CaseListFilters;
  state: CaseListState;
  onFilter: (partial: Partial<CaseListFilters>) => void;
  onClearFilters: () => void;
  onReadNext: () => void;
  onOpenCase: (caseId: number) => void;
};

export function FindCase(props: FindCaseProps) {
  const { scheme } = props;
  const [tab, setTab] = useState<TabId>("scheme");
  const baseId = useId();
  const title = scheme ? `Find a case on ${scheme.name || `scheme ${scheme.schemeId}`}` : "Find a case";
  const panel = TABS.find((item) => item.id === tab)!;

  return (
    <article className="proposal find-case">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          {title}
        </h1>
      </header>
      <div role="tablist" aria-label="Find a case by" className="rules-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${baseId}-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${baseId}-${item.id}-panel`}
            className="rules-tabs__tab"
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-${tab}-panel`} aria-label={panel.panel} className="find-case__panel">
        {tab === "scheme" && (scheme ? <SchemeRecords {...props} /> : <p className="panel__empty">{TEXT.noScheme}</p>)}
        {tab === "client" && <p className="panel__empty">{TEXT.noClientSearch}</p>}
        {tab === "case" && <OpenCaseById onOpen={props.onOpenCase} />}
      </div>
    </article>
  );
}

function SchemeRecords({ filters, state, onFilter, onClearFilters, onReadNext, onOpenCase }: FindCaseProps) {
  const id = useId();
  return (
    <div className="find-case__records">
      <fieldset className="find-case__filters">
        <legend className="find-case__legend">Filters</legend>
        <label className="rules-filter">
          <span className="rules-filter__name">Status</span>
          <select
            className="rules-filter__select"
            value={filters.status}
            onChange={(event) => onFilter({ status: event.target.value as CaseListStatus | "" })}
          >
            <option value="">All</option>
            {CASE_LIST_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
        <label className="rules-filter">
          <span className="rules-filter__name">Type</span>
          <select
            className="rules-filter__select"
            value={filters.type}
            onChange={(event) => onFilter({ type: event.target.value as CaseType | "" })}
          >
            <option value="">All</option>
            {CASE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="rules-filter">
          <span className="rules-filter__name">Date</span>
          <select
            className="rules-filter__select"
            value={filters.dateType}
            onChange={(event) => onFilter({ dateType: event.target.value as CaseDateType })}
          >
            {CASE_DATE_TYPES.map((dateType) => (
              <option key={dateType} value={dateType}>
                {DATE_TYPE_LABELS[dateType]}
              </option>
            ))}
          </select>
        </label>
        <label className="rules-filter">
          <span className="rules-filter__name">From</span>
          <input
            type="date"
            className="rules-filter__select"
            value={filters.from}
            onChange={(event) => onFilter({ from: event.target.value })}
          />
        </label>
        <label className="rules-filter">
          <span className="rules-filter__name">To</span>
          <input
            type="date"
            className="rules-filter__select"
            value={filters.to}
            aria-describedby={`${id}-to-hint`}
            onChange={(event) => onFilter({ to: event.target.value })}
          />
        </label>
        <span className="field__hint" id={`${id}-to-hint`}>
          The To date includes the whole day.
        </span>
        <button type="button" className="small-button" onClick={onClearFilters}>
          Clear filters
        </button>
      </fieldset>
      <RecordList state={state} onReadNext={onReadNext} onOpenCase={onOpenCase} />
    </div>
  );
}

function RecordList({ state, onReadNext, onOpenCase }: { state: CaseListState; onReadNext: () => void; onOpenCase: (caseId: number) => void }) {
  if (state.kind === "none") return null;
  if (state.kind === "reading") {
    return (
      <p className="message__muted" aria-live="polite">
        {TEXT.reading}
      </p>
    );
  }
  if (state.kind === "failed") {
    return (
      <p className="error" role="alert">
        {state.text}
      </p>
    );
  }
  const { rows, total, next } = state;
  const left = unreadCount(state);
  // The count of the records of each case in the list, so that a case with several records says so.
  const perCase = new Map<number, number>();
  for (const row of rows) perCase.set(row.caseId, (perCase.get(row.caseId) ?? 0) + 1);
  return (
    <>
      <p className="find-case__count" aria-live="polite">
        Showing {rows.length} of {plural(total, "case record", "case records")}, newest first. {TEXT.oneRow}
      </p>
      {rows.length === 0 ? (
        <p className="panel__empty">{TEXT.none}</p>
      ) : (
        <ul className="find-case__rows" aria-label="Case records">
          {rows.map((row) => (
            <li key={row.caseRecordId} className="find-case__row">
              <RecordRow row={row} records={perCase.get(row.caseId) ?? 1} onOpenCase={onOpenCase} />
            </li>
          ))}
        </ul>
      )}
      {left > 0 && (
        <div className="find-case__more">
          <button type="button" className="small-button" disabled={next.kind === "reading"} onClick={onReadNext}>
            {next.kind === "reading" ? TEXT.readingNext : `Read the next ${CASE_LIST_PAGE_SIZE}`}
          </button>
          <span className="message__muted">{plural(left, "case record", "case records")} not read yet</span>
        </div>
      )}
      {next.kind === "failed" && (
        <p className="error" role="alert">
          {next.text}
        </p>
      )}
    </>
  );
}

function RecordRow({ row, records, onOpenCase }: { row: CaseRecordRow; records: number; onOpenCase: (caseId: number) => void }) {
  return (
    <button
      type="button"
      className="find-case__pick"
      aria-label={`Open case ${row.caseId}, record ${row.caseRecordId}`}
      onClick={() => onOpenCase(row.caseId)}
    >
      <span className="find-case__line">
        <span className="mono">case {row.caseId}</span>
        <span className="mono">record {row.caseRecordId}</span>
        <span className="mono">client {row.clientId}</span>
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

const CASE_TEXT = {
  field: "Case id",
  hint: "The case id that the SchemeServe case screen shows.",
  invalid: OPEN_CASE_TEXT.invalidId,
} as const;

// The Case id tab. An id that is not a whole number sends no call, and the tab stays open.
function OpenCaseById({ onOpen }: { onOpen: (caseId: number) => void }) {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const id = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    const caseId = parseCaseId(text);
    if (caseId === null) {
      setInvalid(true);
      return;
    }
    onOpen(caseId);
  }

  return (
    <form className="find-scheme__form" onSubmit={submit}>
      <div className="field find-scheme__field">
        <label className="field__label" htmlFor={`${id}-case`}>
          {CASE_TEXT.field}
        </label>
        <input
          id={`${id}-case`}
          className="input mono"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={`${id}-hint`}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(false);
          }}
        />
        <span className="field__hint" id={`${id}-hint`}>
          {CASE_TEXT.hint}
        </span>
      </div>
      <button type="submit" className="primary-button">
        Open case
      </button>
      {invalid && (
        <p className="error" role="alert">
          {CASE_TEXT.invalid}
        </p>
      )}
    </form>
  );
}
