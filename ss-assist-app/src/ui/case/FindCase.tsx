import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { CASE_LIST_PAGE_SIZE, CASE_LIST_STATUSES, parseCaseId, type CaseListStatus } from "../../client/cases";
import type { ClientRow } from "../../domain/case/clients";
import { CASE_DATE_TYPES, CASE_TYPES, isTargetStatus, statusPickerLabel, type CaseDateType } from "../../domain/case/statuses";
import type { Source } from "../../domain/proposal";
import { NothingRead } from "../EmptyPanels";
import { EnvTag } from "../EnvTag";
import { Chevron, FindTabIcon, SchemeIcon } from "../icons";
import { PanelHeader } from "../parts/PanelHeader";
import { formatTime, NotReadCard, SourceRow } from "../parts/SourceRow";
import { LoopStrip, type Stage } from "../Proposal";
import { useReadOnly } from "../read-only";
import { plural } from "../text";
import { ClientSearch } from "./ClientSearch";
import { countText, findDateText, numberText } from "../../jobs/case/find-format";
import { RecordRow, recordsPerCase } from "./RecordRow";
import type { ClientSearchState } from "../../jobs/case/useClientSearch";
import { unreadCount, type CaseListFilters, type CaseListState } from "../../jobs/case/useCaseList";
import { OPEN_CASE_TEXT } from "../../jobs/case/useOpenCase";
import { WorkingLine } from "../parts/WorkingLine";

// The find panel, artboard C01 and the canvas note "findpanel". It takes the proposal column.
// Three tabs: the case records of the open scheme, the client name (artboard C02), and the case id.
// The tabs are toggle buttons in one row, after the label "Find a case", as in C01.
// A record row shows the client id, never a client name. The rows and the client names come from React state only.

export type FindTab = "scheme" | "client" | "case";

const TABS: { id: FindTab; label: string; panel: string; icon: "list" | "person" | "search" }[] = [
  { id: "scheme", label: "Cases of this scheme", panel: "Find in the cases of this scheme", icon: "list" },
  { id: "client", label: "Client name", panel: "Find by client name", icon: "person" },
  { id: "case", label: "Case id", panel: "Find by case id", icon: "search" },
];

const DATE_TYPE_LABELS: Record<CaseDateType, string> = {
  CreatedDate: "Created",
  ModifiedLastDate: "Last modified",
  InceptionDate: "Inception",
  RenewalDate: "Renewal due",
};

// The first rows of a page that show. A button shows the rest of the page, as in C01.
export const FIRST_ROWS = 6;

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
  // The count of the sources that Context lists for the find. The loop strip says "<n> sources read".
  sourcesRead: number;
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

// The summary of a list filter on its button: "All 12" when nothing is chosen, as in C01, the label of one chosen
// value, or the count of the chosen values, such as "2 statuses".
export function listSummary<T extends string>(all: readonly T[], chosen: readonly T[], label: (value: T) => string, many: string): string {
  if (chosen.length === 0) return `All ${all.length}`;
  if (chosen.length === 1) return label(chosen[0]!);
  return `${chosen.length} ${many}`;
}

export function FindCase(props: FindCaseProps) {
  const { scheme, tab, onTab: setTab } = props;
  const labelId = useId();
  const title = scheme ? `Find a case on ${scheme.name || `scheme ${scheme.schemeId}`}: no proposal open` : "Find a case: no proposal open";
  const panel = TABS.find((item) => item.id === tab)!;
  const stages: Stage[] = [
    { name: "Load", status: `${plural(props.sourcesRead, "source", "sources")} read`, done: props.sourcesRead > 0, current: false },
    { name: "Act", status: "no change asked for", done: false, current: false },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];

  return (
    <article className="proposal find-case">
      <PanelHeader>
        <div className="find-case__title-row">
          <h1 className="proposal__title" tabIndex={-1}>
            {title}
          </h1>
          {props.onChangeScheme && (
            <button type="button" className="find-case__link" onClick={props.onChangeScheme}>
              Change scheme
            </button>
          )}
        </div>
        <LoopStrip stages={stages} />
      </PanelHeader>
      <div className="find-case__body">
        <div role="group" aria-labelledby={labelId} className="find-case__tabs">
          <span id={labelId} className="find-case__tabs-label">
            Find a case
          </span>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              className="find-case__tab"
              onClick={() => setTab(item.id)}
            >
              <FindTabIcon name={item.icon} />
              {item.label}
            </button>
          ))}
        </div>
        <div role="region" aria-label={panel.panel} className="find-case__panel">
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
      </div>
    </article>
  );
}

type FilterName = "Status" | "Type" | "Date" | "From" | "To";

// One button of the filter row and its chooser, artboard C01. The chooser is a small non-modal dialog with a name.
// It closes on Escape, on a second press of its button, on a click outside it, and when the focus leaves it.
// Escape and the button return the focus to the button. A click outside or a Tab out leaves the focus where it went.
// When the chooser would pass the right edge of the filter row, it aligns to the right edge of its button.
function FilterChooser(props: {
  name: FilterName;
  summary: string;
  // True when the filter holds a value. The button then shows as set.
  set: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { name, summary, set, open, onOpen, onClose, children } = props;
  const wrapRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const chooserId = useId();
  const [alignEnd, setAlignEnd] = useState(false);

  // Measure before paint, so the chooser never shows outside the column.
  useLayoutEffect(() => {
    if (!open) {
      setAlignEnd(false);
      return;
    }
    const row = wrapRef.current?.closest(".find-case__filters");
    const chooser = wrapRef.current?.querySelector("[role='dialog']");
    if (!row || !chooser) return;
    setAlignEnd(chooser.getBoundingClientRect().right > row.getBoundingClientRect().right);
  }, [open]);

  // The focus moves to the first control of the chooser when it opens.
  useEffect(() => {
    if (!open) return;
    wrapRef.current?.querySelector<HTMLElement>("[role='dialog'] input, [role='dialog'] select")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function down(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) closeRef.current();
    }
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  function closeToButton() {
    onClose();
    buttonRef.current?.focus();
  }

  // A focus that moves out of the chooser and its button closes it. A focus that goes nowhere, such as a switch of
  // window, gives no relatedTarget and keeps it open.
  function focusOut(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (open && next && wrapRef.current && !wrapRef.current.contains(next)) onClose();
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    closeToButton();
  }

  return (
    <span ref={wrapRef} className="find-filter" onKeyDown={keyDown} onBlur={focusOut}>
      <button
        ref={buttonRef}
        type="button"
        className={set ? "find-filter__button find-filter__button--set" : "find-filter__button"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? chooserId : undefined}
        onClick={() => (open ? closeToButton() : onOpen())}
      >
        <span className="find-filter__name">{name}:</span> {summary}
        <Chevron open />
      </button>
      {open && (
        <div
          role="dialog"
          id={chooserId}
          aria-label={`${name} filter`}
          className={alignEnd ? "find-filter__chooser find-filter__chooser--end" : "find-filter__chooser"}
        >
          {children}
        </div>
      )}
    </span>
  );
}

// The check boxes of a list filter. No box checked is no filter.
function CheckList<T extends string>(props: {
  all: readonly T[];
  chosen: readonly T[];
  label: (value: T) => string;
  onChange: (chosen: T[]) => void;
}) {
  const { all, chosen, label, onChange } = props;
  return (
    <>
      {all.map((value) => (
        <label key={value} className="find-filter__check">
          <input
            type="checkbox"
            checked={chosen.includes(value)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, value] : chosen.filter((item) => item !== value))}
          />
          {label(value)}
        </label>
      ))}
    </>
  );
}

function SchemeRecords({ filters, state, onFilter, onClearFilters, onReadNext, onOpenCase, datesReversed }: FindCaseProps) {
  const id = useId();
  const labelId = `${id}-filters`;
  const [open, setOpen] = useState<FilterName | null>(null);
  const chooser = (name: FilterName) => ({ name, open: open === name, onOpen: () => setOpen(name), onClose: () => setOpen(null) });
  const datesSet = filters.from !== "" || filters.to !== "";

  return (
    <div className="find-case__records">
      <div role="group" aria-labelledby={labelId} className="find-case__filters">
        <span id={labelId} className="find-case__filters-label">
          Filters
        </span>
        <FilterChooser
          {...chooser("Status")}
          summary={listSummary(CASE_LIST_STATUSES, filters.statuses, statusLabel, "statuses")}
          set={filters.statuses.length > 0}
        >
          <CheckList all={CASE_LIST_STATUSES} chosen={filters.statuses} label={statusLabel} onChange={(statuses) => onFilter({ statuses })} />
        </FilterChooser>
        <FilterChooser {...chooser("Type")} summary={listSummary(CASE_TYPES, filters.types, (type) => type, "types")} set={filters.types.length > 0}>
          <CheckList all={CASE_TYPES} chosen={filters.types} label={(type) => type} onChange={(types) => onFilter({ types })} />
        </FilterChooser>
        <FilterChooser {...chooser("Date")} summary={DATE_TYPE_LABELS[filters.dateType]} set={datesSet}>
          <label className="find-filter__label" htmlFor={`${id}-date`}>
            Date
          </label>
          <select
            id={`${id}-date`}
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
        </FilterChooser>
        <FilterChooser {...chooser("From")} summary={filters.from ? findDateText(filters.from) : "Any"} set={filters.from !== ""}>
          <label className="find-filter__label" htmlFor={`${id}-from`}>
            From
          </label>
          <input
            id={`${id}-from`}
            type="date"
            className="rules-filter__select"
            value={filters.from}
            onChange={(event) => onFilter({ from: event.target.value })}
          />
        </FilterChooser>
        {/* The To date includes the whole day. Core compares EndDate as the end of that day
            (CasesApi/DAL/CaseRecordsDb.cs:327-332). C01 shows no hint for it. */}
        <FilterChooser {...chooser("To")} summary={filters.to ? findDateText(filters.to) : "Any"} set={filters.to !== ""}>
          <label className="find-filter__label" htmlFor={`${id}-to`}>
            To
          </label>
          <input
            id={`${id}-to`}
            type="date"
            className="rules-filter__select"
            value={filters.to}
            onChange={(event) => onFilter({ to: event.target.value })}
          />
        </FilterChooser>
        <button
          type="button"
          className="small-button"
          onClick={() => {
            setOpen(null);
            onClearFilters();
          }}
        >
          Clear filters
        </button>
      </div>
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
      <WorkingLine text={TEXT.reading} />
    );
  }
  if (state.kind === "failed") {
    return (
      <p className="error" role="alert">
        {state.text}
      </p>
    );
  }
  // The key of the query. A new query shows the first rows again, because the page then starts again.
  return <ListedRecords key={state.key} state={state} onReadNext={onReadNext} onOpenCase={onOpenCase} />;
}

function ListedRecords({
  state,
  onReadNext,
  onOpenCase,
}: {
  state: Extract<CaseListState, { kind: "listed" }>;
  onReadNext: () => void;
  onOpenCase: (caseId: number) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  // True after a press on "<n> more case records on this page". The focus then moves to the first row that was hidden.
  const [focusFirstHidden, setFocusFirstHidden] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const { rows, total, next } = state;
  const left = unreadCount(state);
  const perCase = recordsPerCase(rows);
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const hidden = rows.length - shown.length;

  useEffect(() => {
    if (!focusFirstHidden) return;
    setFocusFirstHidden(false);
    listRef.current?.children[FIRST_ROWS]?.querySelector<HTMLElement>("button")?.focus();
  }, [focusFirstHidden]);

  return (
    <>
      <p className="find-case__count" aria-live="polite">
        Showing {numberText(rows.length)} of {countText(total, "case record", "case records")}, newest first. {TEXT.oneRow}
      </p>
      {rows.length === 0 ? (
        <p className="panel__empty">{TEXT.none}</p>
      ) : (
        <ul ref={listRef} className="find-case__rows" aria-label="Case records">
          {shown.map((row) => (
            <li key={row.caseRecordId} className="find-case__row">
              <RecordRow row={row} records={perCase.get(row.caseId) ?? 1} onOpenCase={onOpenCase} />
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button
          type="button"
          className="find-case__link find-case__show-all"
          onClick={() => {
            setShowAll(true);
            setFocusFirstHidden(true);
          }}
        >
          <Chevron open />
          {countText(hidden, "more case record", "more case records")} on this page
        </button>
      )}
      {left > 0 && (
        <div className="find-case__more">
          <button
            type="button"
            className="small-button"
            disabled={next.kind === "reading"}
            onClick={() => {
              // The new rows come after the rows that show, so every row of the list shows from now on.
              setShowAll(true);
              onReadNext();
            }}
          >
            {next.kind === "reading" ? TEXT.readingNext : `Read the next ${CASE_LIST_PAGE_SIZE}`}
          </button>
          <span className="find-case__unread">{countText(left, "case record", "case records")} not read yet</span>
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
  const readOnly = useReadOnly();
  if (!scheme && list.sources.length === 0 && list.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {scheme && (
        <li className="source-row">
          <div className="source-row__head">
            <span className="source-row__icon">
              <SchemeIcon />
            </span>
            <span className="source-row__name">{scheme.name || `Scheme ${scheme.schemeId}`}</span>
            {readOnly && <span className="source-row__read-only">Read only</span>}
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
      <NotReadCard lines={scheme && !caseOpen ? [...list.notRead, TEXT.noCase] : list.notRead} />
    </ul>
  );
}
