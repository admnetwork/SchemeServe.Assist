import { useId, useState, type FormEvent } from "react";
import { CASE_LIST_PAGE_SIZE, CASE_LIST_STATUSES, parseCaseId, type CaseListStatus } from "../../client/cases";
import type { ClientRow } from "../../domain/case/clients";
import { CASE_DATE_TYPES, CASE_TYPES, isTargetStatus, statusPickerLabel, type CaseDateType } from "../../domain/case/statuses";
import type { Source } from "../../domain/proposal";
import { NothingRead } from "../EmptyPanels";
import { EnvTag } from "../EnvTag";
import { formatTime, NotReadRow, SourceRow } from "../parts/SourceRow";
import { plural } from "../text";
import { ClientSearch } from "./ClientSearch";
import { RecordRow, recordsPerCase } from "./RecordRow";
import type { ClientSearchState } from "./useClientSearch";
import { unreadCount, type CaseListFilters, type CaseListState } from "./useCaseList";
import { OPEN_CASE_TEXT } from "./useOpenCase";

// The find panel, artboard C01 and the canvas note "findpanel". It takes the proposal column.
// Three tabs: the case records of the open scheme, the client name (artboard C02), and the case id.
// A record row shows the client id, never a client name. The rows and the client names come from React state only.

export type FindTab = "scheme" | "client" | "case";

const TABS: { id: FindTab; label: string; panel: string }[] = [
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
  reading: "Reading the case records",
  readingNext: "Reading the next 100",
  none: "No case records match the filters.",
  oneRow: "One row is one record, so a case with several records shows more than once.",
  reversedDates: "The From date is after the To date.",
  schemeSize: "1 scheme, name and id only",
  noCase: "No case is open, so no answers or referrals were read.",
} as const;

export type FindCaseProps = {
  // The open scheme, if any.
  scheme?: { schemeId: number; name: string };
  filters: CaseListFilters;
  state: CaseListState;
  onFilter: (partial: Partial<CaseListFilters>) => void;
  onClearFilters: () => void;
  onReadNext: () => void;
  onOpenCase: (caseId: number) => void;
  // True when the From date is after the To date. The list then reads nothing.
  datesReversed: boolean;
  // Opens the scheme search of the subject bar. Absent when no scheme is open, because that search is open then.
  onChangeScheme?: () => void;
  // The client search: its state, a search, and a pick of a client.
  clients: ClientSearchState;
  onSearchClients: (text: string) => void;
  onPickClient: (client: ClientRow) => void;
  // The tab that shows. The workspace keeps it, so the tab stays when the find panel shows again.
  tab: FindTab;
  onTab: (tab: FindTab) => void;
};

// The text of a status in the filter. Pending shows as "Pending (Invited)", as in the status picker. The query sends "Pending".
function statusLabel(status: CaseListStatus): string {
  return isTargetStatus(status) ? statusPickerLabel(status) : status;
}

// The summary of a list filter: "All 3" when nothing is chosen, as in C01, else the chosen names.
function chosenText<T extends string>(all: readonly T[], chosen: readonly T[], label: (value: T) => string): string {
  if (chosen.length === 0) return `All ${all.length}`;
  return all.filter((value) => chosen.includes(value)).map(label).join(", ");
}

// A list filter as a group of check boxes. No box checked is no filter.
function CheckGroup<T extends string>(props: {
  name: string;
  all: readonly T[];
  chosen: readonly T[];
  label: (value: T) => string;
  onChange: (chosen: T[]) => void;
}) {
  const { name, all, chosen, label, onChange } = props;
  return (
    <fieldset className="find-case__group">
      <legend className="rules-filter__name">{name}</legend>
      <span className="find-case__chosen">{chosenText(all, chosen, label)}</span>
      {all.map((value) => (
        <label key={value} className="find-case__check">
          <input
            type="checkbox"
            checked={chosen.includes(value)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, value] : chosen.filter((item) => item !== value))}
          />
          {label(value)}
        </label>
      ))}
    </fieldset>
  );
}

export function FindCase(props: FindCaseProps) {
  const { scheme, tab, onTab: setTab } = props;
  const baseId = useId();
  const title = scheme ? `Find a case on ${scheme.name || `scheme ${scheme.schemeId}`}` : "Find a case";
  const panel = TABS.find((item) => item.id === tab)!;

  return (
    <article className="proposal find-case">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          {title}
        </h1>
        {props.onChangeScheme && (
          <button type="button" className="small-button" onClick={props.onChangeScheme}>
            Change scheme
          </button>
        )}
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
        {tab === "client" && (
          <ClientSearch
            state={props.clients}
            openSchemeId={scheme?.schemeId}
            onSearch={props.onSearchClients}
            onPick={props.onPickClient}
            onOpenCase={props.onOpenCase}
          />
        )}
        {tab === "case" && <OpenCaseById onOpen={props.onOpenCase} />}
      </div>
    </article>
  );
}

function SchemeRecords({ filters, state, onFilter, onClearFilters, onReadNext, onOpenCase, datesReversed }: FindCaseProps) {
  const id = useId();
  return (
    <div className="find-case__records">
      <fieldset className="find-case__filters">
        <legend className="find-case__legend">Filters</legend>
        <CheckGroup
          name="Status"
          all={CASE_LIST_STATUSES}
          chosen={filters.statuses}
          label={statusLabel}
          onChange={(statuses) => onFilter({ statuses })}
        />
        <CheckGroup name="Type" all={CASE_TYPES} chosen={filters.types} label={(type) => type} onChange={(types) => onFilter({ types })} />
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
      {datesReversed ? (
        <p className="error" role="alert">
          {TEXT.reversedDates}
        </p>
      ) : (
        <RecordList state={state} onReadNext={onReadNext} onOpenCase={onOpenCase} />
      )}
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
  const perCase = recordsPerCase(rows);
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

export type FindContextProps = {
  // The open scheme. readAt is the time of the scheme read of its open, when Assist has it.
  scheme?: { schemeId: number; name: string; readAt?: string };
  environment: Source["environment"];
  // The page of case records and its not-read lines, from caseListContext.
  list: { sources: Source[]; notRead: string[] };
  caseOpen: boolean;
};

// The counts of the Context rail of the find panel, from the same rows that FindContext shows.
export function findContextCounts({ scheme, list, caseOpen }: Omit<FindContextProps, "environment">): { sources: number; notRead: number } {
  return {
    sources: (scheme ? 1 : 0) + list.sources.length,
    notRead: list.notRead.length + (scheme && !caseOpen ? 1 : 0),
  };
}

// Part 1 for the find panel, as in C01: the scheme (name and id only), the page of case records, and what was not read.
export function FindContext({ scheme, environment, list, caseOpen }: FindContextProps) {
  if (!scheme && list.sources.length === 0 && list.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {scheme && (
        <li className="source-row">
          <div className="source-row__head">
            <span className="source-row__name">{scheme.name || `Scheme ${scheme.schemeId}`}</span>
            {environment === "live" && <span className="source-row__read-only">Read only</span>}
          </div>
          <div className="source-row__meta">
            <EnvTag environment={environment} />
            <span className="mono">{scheme.schemeId}</span>
            {scheme.readAt && <time dateTime={scheme.readAt}>read {formatTime(scheme.readAt)}</time>}
            <span>{TEXT.schemeSize}</span>
          </div>
        </li>
      )}
      {list.sources.map((source) => (
        <SourceRow key={source.id} source={source} />
      ))}
      {list.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
      {scheme && !caseOpen && <NotReadRow text={TEXT.noCase} />}
    </ul>
  );
}
