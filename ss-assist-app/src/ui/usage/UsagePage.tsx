import { Fragment, memo, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { FetchLike } from "../../client/auth";
import { isAdmSuperUser } from "../../client/claims";
import type { Session } from "../../client/session";
import type { CallFigures, CoreFigures, FigureName, FigureSource, IngestionJobRow, JobNotCompleteRow, JobRow, ModelFigures, ModelRow, SiteWorkflowRow, SourcedNumber, UsageReport } from "../../domain/usage/report";
import { bytesOf, fileDocument, type FileDocument } from "../../domain/office/file-document";
import { downloadFile, type Download } from "../../jobs/download";
import { EnvTag } from "../EnvTag";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { usageCsv, usageCsvName } from "./usage-csv";
import { countText, FIGURE_LABELS, markText, NOT_KNOWN, SOURCE_TEXT, usdText } from "./usage-figures";
import { checkPeriod, defaultPeriod, MAX_PERIOD_DAYS } from "./usage-period";
import {
  coreGapText,
  coreText,
  coreUnmatchedText,
  distributionMark,
  distributionRows,
  gapText,
  isOverNotCompleteLimit,
  isWhole,
  mixedRatesText,
  priceText,
  unmatchedText,
  USAGE_TEXT,
  type DistributionRow,
} from "./usage-text";
import { useUsageReport, type CoreCount, type UsageReady, type UsageState } from "./useUsageReport";

// The usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page). It shows what the model calls of
// Assist cost, and the load of each job on Core. It reads the log records of the environment of the session, and it
// writes nothing. useUsageReport holds the rows in memory.

type UsagePageProps = { session: Session; fetch: FetchLike; onSessionEnded: () => void; download?: Download };

export function UsagePage(props: UsagePageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The focus goes to the heading when the page opens, so a keyboard user starts at the top of the page.
  useEffect(() => focusTitle(heading.current), []);
  const { identity } = props.session;
  return (
    <article className="proposal usage">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {USAGE_TEXT.title}
        </h1>
        <EnvTag environment={identity.environment} />
      </PanelHeader>
      {isAdmSuperUser(identity.accessGroup) ? <UsageReads {...props} /> : <p className="banner banner--stop">{USAGE_TEXT.needsSuperUser}</p>}
    </article>
  );
}

function UsageReads(props: UsagePageProps) {
  const { state, report, search, countCore } = useUsageReport(props);
  const { session, download = downloadFile } = props;
  const csvFile = (ready: UsageReady, shown: UsageReport): FileDocument => {
    const { environment } = session.identity;
    return fileDocument({ name: usageCsvName(environment, ready.query), type: "text/csv;charset=utf-8", content: usageCsv({ environment, ready, report: shown }), place: "usage-report" });
  };
  const exportCsv = (file: FileDocument) => download(file.name, bytesOf(file), file.type);
  return (
    <>
      <p className="compare__lead">{USAGE_TEXT.lead}</p>
      <PeriodForm onSearch={(query) => void search(query)} />
      <div className="usage__status">
        <p role="status" aria-label="Read of the usage records" className={state.status === "failed" ? "compare__status compare__status--failed" : "compare__status"}>
          {state.status === "reading" ? <WorkingLine text={readText(state)} as="span" live={false} /> : readText(state)}
        </p>
        {state.status === "reading" && <Progress label="Days read" done={state.done} total={state.total} />}
      </div>
      {state.status === "ready" && report && <ReportView ready={state} report={report} onCount={() => void countCore()} onExport={() => exportCsv(csvFile(state, report))} file={() => csvFile(state, report)} />}
    </>
  );
}

function PeriodForm({ onSearch }: { onSearch: (query: UsageReady["query"]) => void }) {
  const id = useId();
  const [fields, setFields] = useState(() => ({ ...defaultPeriod(new Date()), site: "" }));
  const check = checkPeriod(fields, new Date());
  const reasonId = `${id}-reason`;
  const input = (name: keyof typeof fields, label: string, field: "period" | "site") => {
    const wrong = !check.ok && check.field === field;
    return (
      <div className="compare__choice">
        <label htmlFor={`${id}-${name}`} className="compare__label">
          {label}
        </label>
        <input
          id={`${id}-${name}`}
          type={field === "site" ? "text" : "date"}
          inputMode={field === "site" ? "numeric" : undefined}
          autoComplete="off"
          className="rules-filter__select"
          value={fields[name]}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? reasonId : undefined}
          onChange={(event) => {
            const { value } = event.target;
            setFields((current) => ({ ...current, [name]: value }));
          }}
        />
      </div>
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (check.ok) onSearch(check.query);
  };
  return (
    <form aria-label="Period and site" onSubmit={submit}>
      <div className="compare__choices">
        {input("from", "From", "period")}
        {input("to", "To", "period")}
        {input("site", "Site id (optional)", "site")}
        <button type="submit" className="small-button" disabled={!check.ok} aria-disabled={!check.ok} aria-describedby={check.ok ? undefined : reasonId}>
          Show usage
        </button>
      </div>
      <p className="compare__note">{USAGE_TEXT.period}</p>
      {!check.ok && (
        <p id={reasonId} className="usage__reason">
          {check.reason}
        </p>
      )}
    </form>
  );
}

function readText(state: UsageState): string {
  switch (state.status) {
    case "idle":
      return "";
    case "reading":
      return `Assist is reading the usage records of ${plural(state.total, "day", "days")}.`;
    case "failed":
      return state.reason;
    case "ready": {
      const text = `Assist read ${plural(state.events.length, "usage record", "usage records")} of ${plural(state.days, "day", "days")}.`;
      return isWhole(state) ? text : `${text} ${USAGE_TEXT.statusNotWhole}`;
    }
  }
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div className="usage__progress">
      <progress aria-label={label} value={done} max={total} />
      <span aria-hidden="true">
        {done} of {total}
      </span>
    </div>
  );
}

type ReportViewProps = { ready: UsageReady; report: UsageReport; onCount: () => void; onExport: () => void; file: () => FileDocument };

function ReportView({ ready, report, onCount, onExport, file }: ReportViewProps) {
  const { query, unmatched, gaps } = ready;
  const { rates } = report;
  const site = query.siteId === undefined ? "every site" : `site ${query.siteId}`;
  return (
    <>
      <section className="proposal-part" aria-label="Period of the report">
        <h2 className="proposal-part__title">
          {query.from} to {query.to}, {site}
        </h2>
        {gaps.length > 0 && (
          <div className="banner banner--unknown-outcome">
            <p className="usage__line">{USAGE_TEXT.notWhole}</p>
            <ul className="usage__list">
              {gaps.map((gap, index) => (
                <li key={index}>{gapText(gap)}</li>
              ))}
            </ul>
          </div>
        )}
        {unmatched > 0 && <p className="banner banner--unknown-outcome usage__line">{unmatchedText(unmatched)}</p>}
        {isOverNotCompleteLimit(report) && <p className="banner banner--unknown-outcome usage__line">{USAGE_TEXT.notComplete}</p>}
        {rates.mixedRateDates && <p className="banner banner--unknown-outcome usage__line">{mixedRatesText(rates)}</p>}
        {ready.events.length === 0 ? (
          <p className="proposal-part__text">{isWhole(ready) ? USAGE_TEXT.empty : USAGE_TEXT.noneRead}</p>
        ) : (
          <>
            <Totals report={report} />
            <div className="usage__actions">
              <button type="button" className="small-button" onClick={onExport}>
                {USAGE_TEXT.export}
              </button>
              <ViewButton label={FILE_VIEWER_TEXT.view} file={file} />
              <About label="About these figures">
                <p>{priceText(rates)}</p>
                <p>{USAGE_TEXT.marks}</p>
                <p>{USAGE_TEXT.exportNote}</p>
              </About>
            </div>
          </>
        )}
      </section>
      {ready.events.length > 0 && (
        <>
          <CostTables report={report} />
          {ready.jobIds.length > 0 && <CorePart core={ready.core} jobs={ready.jobIds.length} onCount={onCount} />}
          <JobTables report={report} />
        </>
      )}
    </>
  );
}

function About({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="usage-about">
      <summary>{label}</summary>
      {children}
    </details>
  );
}

// The answer of the page comes first: the cost of the period.
const Totals = memo(function Totals({ report }: { report: UsageReport }) {
  const { total } = report.models;
  const items: [string, ReactNode][] = [
    [FIGURE_LABELS.usdEstimate, cost(total)],
    [FIGURE_LABELS.modelCalls, count(total.modelCalls)],
    [USAGE_TEXT.jobs, count(report.jobs.length)],
    [USAGE_TEXT.notCompleteJobs, count(report.jobsNotComplete.length)],
  ];
  return (
    <dl className="usage-totals" aria-label="Totals of the period">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
});

// The tables take only the report, so the progress of the Core count does not render them again.
const CostTables = memo(function CostTables({ report }: { report: UsageReport }) {
  const { models, siteWorkflows } = report;
  const date = report.rates.priceDate;
  const total: ModelTableRow = { model: null, ...models.total };
  return (
    <>
      <TablePart
        title={USAGE_TEXT.models}
        note={USAGE_TEXT.modelsNote}
        columns={modelColumns(date)}
        rows={models.rows.length === 0 ? [] : [...models.rows, total]}
        keyOf={(row) => row.model ?? "total"}
        empty={USAGE_TEXT.noModels}
      >
        {models.conversions > 0 && (
          <p className="compare__note">
            {plural(models.conversions, "conversion is", "conversions are")} not in this table. The cost is not known, because a conversion has no neurons.
          </p>
        )}
      </TablePart>
      <TablePart title={USAGE_TEXT.siteWorkflows} note={USAGE_TEXT.siteWorkflowsNote} columns={siteColumns(date)} rows={siteWorkflows} keyOf={(row) => `${row.siteId}|${row.workflow}`} />
    </>
  );
});

const JobTables = memo(function JobTables({ report }: { report: UsageReport }) {
  const { ingestion } = report;
  const date = report.rates.priceDate;
  return (
    <>
      <TablePart title={USAGE_TEXT.jobs} columns={jobColumns(date)} rows={report.jobs} keyOf={jobKey} empty={USAGE_TEXT.noJobs} />
      <TablePart
        title={USAGE_TEXT.notCompleteJobs}
        note={USAGE_TEXT.notCompleteNote}
        columns={notCompleteColumns(date)}
        rows={report.jobsNotComplete}
        keyOf={jobKey}
        empty="Each job of this period is complete."
      />
      <TablePart
        title={USAGE_TEXT.distributions}
        note={USAGE_TEXT.distributionsNote}
        columns={distributionColumns(date)}
        rows={ingestion.jobs.length === 0 ? [] : distributionRows(ingestion)}
        keyOf={(row) => row.figure}
        empty={USAGE_TEXT.noIngestion}
      >
        {ingestion.jobsWithNoModelCall > 0 && (
          <p className="compare__note">
            {plural(ingestion.jobsWithNoModelCall, "ingestion job", "ingestion jobs")} made no model call ({markText("jobsWithNoModelCall", date)}). The distributions leave out such a
            job.
          </p>
        )}
      </TablePart>
      {ingestion.jobs.length > 0 && (
        <TablePart title={USAGE_TEXT.ingestionJobs} note={USAGE_TEXT.mappingUnits} columns={ingestionColumns(date)} rows={ingestion.jobs} keyOf={jobKey} />
      )}
    </>
  );
});

function CorePart({ core, jobs, onCount }: { core: CoreCount; jobs: number; onCount: () => void }) {
  const titleId = useId();
  const { run } = core;
  const off = run.status === "reading" || core.countedJobIds.length === jobs;
  const text = coreText(core, jobs);
  const gapWarning = coreGapText(core);
  return (
    <section className="proposal-part" aria-labelledby={titleId}>
      <h2 id={titleId} className="proposal-part__title">
        {USAGE_TEXT.core}
      </h2>
      <p className="compare__note">{USAGE_TEXT.coreNote}</p>
      <div>
        {/* No disabled attribute: the button keeps the focus of a keyboard user while the count runs. */}
        <button
          type="button"
          className="small-button"
          aria-disabled={off}
          onClick={() => {
            if (!off) onCount();
          }}
        >
          {USAGE_TEXT.count}
        </button>
      </div>
      <div className="usage__status">
        <p role="status" aria-label="Count of the Core calls" className={run.status === "failed" ? "compare__status compare__status--failed" : "compare__status"}>
          {run.status === "reading" ? <WorkingLine text={text} as="span" live={false} /> : text}
        </p>
        {run.status === "reading" && <Progress label="Jobs read" done={run.done} total={run.total} />}
      </div>
      {gapWarning !== undefined && (
        <p className="banner banner--unknown-outcome usage__line">
          {gapWarning} Select {USAGE_TEXT.count} to read it again.
        </p>
      )}
      {core.unmatched > 0 && <p className="compare__note">{coreUnmatchedText(core.unmatched)}</p>}
    </section>
  );
}

type Column<Row> = {
  label: string;
  // The class and the source of the figure.
  mark?: string;
  number?: boolean;
  // The figure shows below the row, after "Details". Then the table fits the panel, and nobody must scroll it sideways.
  detail?: boolean;
  cell: (row: Row) => ReactNode;
};

const inDetail = <Row,>(columns: readonly Column<Row>[]): Column<Row>[] => columns.map((column) => ({ ...column, detail: true }));

type TablePartProps<Row> = {
  title: string;
  note?: string;
  // The first column names the row.
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  keyOf: (row: Row) => string;
  // The text when there are no rows.
  empty?: string;
  children?: ReactNode;
};

// A table with its title. "About this table" holds its note, and the class and the source of each figure.
// The area takes the keyboard focus, because it can still scroll in a very narrow panel.
function TablePart<Row>({ title, note, columns, rows, keyOf, empty, children }: TablePartProps<Row>) {
  const titleId = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [first, ...others] = columns.filter(({ detail }) => !detail);
  const details = columns.filter(({ detail }) => detail);
  const marked = columns.filter(({ mark }) => mark !== undefined);
  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <section className="proposal-part" aria-labelledby={titleId}>
      <h2 id={titleId} className="proposal-part__title">
        {title}
      </h2>
      {rows.length === 0 && empty !== undefined ? <p className="proposal-part__text">{empty}</p> : null}
      {children}
      {rows.length > 0 && first !== undefined && (
        <div className="usage-table" role="region" aria-label={`${title}, table`} tabIndex={0}>
          <table aria-labelledby={titleId}>
            <thead>
              <tr>
                {[first, ...others].map(({ label, number }) => (
                  <th key={label} scope="col" className={number ? "usage-table__number" : undefined}>
                    <span data-label>{label}</span>
                  </th>
                ))}
                {details.length > 0 && <td />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const key = keyOf(row);
                const isOpen = open.has(key);
                return (
                  <Fragment key={key}>
                    <tr>
                      <th scope="row">{first.cell(row)}</th>
                      {others.map(({ label, number, cell }) => (
                        <td key={label} className={number ? "usage-table__number" : undefined}>
                          {cell(row)}
                        </td>
                      ))}
                      {details.length > 0 && (
                        <td className="usage-table__number">
                          <button type="button" className="usage-table__more" aria-expanded={isOpen} onClick={() => toggle(key)}>
                            {isOpen ? "Hide" : "Details"}
                          </button>
                        </td>
                      )}
                    </tr>
                    {isOpen && (
                      <tr className="usage-table__detail">
                        <td colSpan={others.length + 2}>
                          <dl>
                            {details.map(({ label, cell }) => (
                              <div key={label}>
                                <dt>{label}</dt>
                                <dd>{cell(row)}</dd>
                              </div>
                            ))}
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <About label="About this table">
          {note !== undefined && <p>{note}</p>}
          <ul>
            {marked.map(({ label, mark }) => (
              <li key={label}>
                <strong>{label}</strong>: {mark}
              </li>
            ))}
          </ul>
        </About>
      )}
    </section>
  );
}

function Absent({ text }: { text: string }) {
  return <span className="usage-table__absent">{text}</span>;
}

function count(value: number | null): ReactNode {
  return value === null ? <Absent text={NOT_KNOWN} /> : countText(value);
}

function usd(value: number | null): ReactNode {
  return value === null ? <Absent text={NOT_KNOWN} /> : usdText(value);
}

// The cost, with the number of the calls that it leaves out.
function cost(figures: Pick<ModelFigures, "usdEstimate" | "modelCallsWithNoNeurons">): ReactNode {
  const { usdEstimate, modelCallsWithNoNeurons: left } = figures;
  if (usdEstimate === null || left === 0) return usd(usdEstimate);
  return (
    <>
      {usdText(usdEstimate)} <span className="usage-table__mark">without {plural(left, "call", "calls")}</span>
    </>
  );
}

function withSource(value: ReactNode, source: FigureSource): ReactNode {
  return (
    <>
      {value} <span className="usage-table__mark">{SOURCE_TEXT[source]}</span>
    </>
  );
}

function sourced(value: SourcedNumber | null): ReactNode {
  return value === null ? count(null) : withSource(countText(value.value), value.source);
}

// "scheme-edit" gives "Scheme edit".
function nameText(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");
}

function figure<Row>(name: FigureName, rateDate: string, cell: (row: Row) => ReactNode, number = true): Column<Row> {
  return { label: FIGURE_LABELS[name], mark: markText(name, rateDate), number, cell };
}

type JobId = { jobId: string; siteId: number; userId: number };

// The report makes one job of one id, one site, and one user.
function jobKey({ siteId, userId, jobId }: JobId): string {
  return `${siteId}|${userId}|${jobId}`;
}

// The start of the id finds the job. The details have the whole id.
const JOB_COLUMN: Column<JobId> = {
  label: "Job",
  cell: (row) => (
    <span className="mono" title={row.jobId}>
      {row.jobId.slice(0, 8)}
    </span>
  ),
};
const SITE_COLUMN: Column<JobId> = { label: "Site id", number: true, cell: (row) => row.siteId };
const JOB_DETAILS: readonly Column<JobId>[] = [
  { label: "Job id", detail: true, cell: (row) => <span className="mono">{row.jobId}</span> },
  { label: "User id", detail: true, cell: (row) => row.userId },
];

function costColumn(date: string): Column<ModelFigures> {
  return figure("usdEstimate", date, cost);
}

function callsColumn(date: string): Column<ModelFigures> {
  return figure("modelCalls", date, (row) => count(row.modelCalls));
}

function tokenColumns(date: string): Column<ModelFigures>[] {
  return [figure("tokensIn", date, (row) => count(row.tokensIn)), figure("tokensOut", date, (row) => count(row.tokensOut))];
}

function neuronsColumn(date: string): Column<ModelFigures> {
  return figure("neurons", date, (row) => count(row.neurons));
}

function unpricedColumn(date: string): Column<ModelFigures> {
  return figure("modelCallsWithNoNeurons", date, (row) => count(row.modelCallsWithNoNeurons));
}

// The figures of the calls that the details of a row hold.
function callDetails(date: string): Column<CallFigures>[] {
  return inDetail<CallFigures>([
    ...tokenColumns(date),
    unpricedColumn(date),
    figure("conversions", date, (row) => count(row.conversions)),
    figure("conversionsWithNoNeurons", date, (row) => count(row.conversionsWithNoNeurons)),
  ]);
}

// A null model marks the total row.
type ModelTableRow = Omit<ModelRow, "model"> & { model: ModelRow["model"] | null };

function modelColumns(date: string): Column<ModelTableRow>[] {
  return [
    figure("model", date, (row) => (row.model === null ? <strong>Total</strong> : <span className="mono">{row.model}</span>), false),
    costColumn(date),
    callsColumn(date),
    neuronsColumn(date),
    ...tokenColumns(date),
    unpricedColumn(date),
  ];
}

function siteColumns(date: string): Column<SiteWorkflowRow>[] {
  return [
    { label: "Site id", cell: (row) => row.siteId },
    // The source of the workflow is in the note of the table.
    { label: FIGURE_LABELS.workflow, cell: (row) => nameText(row.workflow) },
    figure("jobs", date, (row) => count(row.jobs)),
    figure("jobsNotComplete", date, (row) => count(row.jobsNotComplete)),
    costColumn(date),
    callsColumn(date),
    neuronsColumn(date),
    ...callDetails(date),
  ];
}

// A job that the page did not count yet shows "not counted". A job with no record shows 0.
function core(read: (figures: CoreFigures) => string): (row: JobRow) => ReactNode {
  return (row) => (row.core === null ? <Absent text={USAGE_TEXT.notCounted} /> : read(row.core));
}

// A period has 31 days at most, so the short time needs no year. The title has the whole time.
const shortTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const startColumn: Column<JobRow> = {
  label: "Start (UTC)",
  cell: (row) => (
    <span className="usage-table__time" title={row.startedAt}>
      {shortTime.format(new Date(row.startedAt)).replace(",", "")}
    </span>
  ),
};

// The source shows only for a workflow that the browser reported. The note of the figure says so.
function workflowColumn(date: string): Column<JobRow> {
  const column = figure<JobRow>("workflow", date, (row) => (row.workflowSource === "browser" ? withSource(nameText(row.workflow), "browser") : nameText(row.workflow)), false);
  return { ...column, mark: `${SOURCE_TEXT.measured}, or as the row says` };
}

function outcomeColumn(date: string): Column<JobRow> {
  return figure("outcome", date, (row) => (row.outcome === null ? <Absent text={NOT_KNOWN} /> : nameText(row.outcome)), false);
}

function coreColumn(date: string): Column<JobRow> {
  return figure("coreRecords", date, core((figures) => countText(figures.records)));
}

function jobDetails(date: string): Column<JobRow>[] {
  return [
    ...JOB_DETAILS,
    ...callDetails(date),
    ...inDetail<JobRow>([
      figure("inputKind", date, (row) => row.input.kind ?? <Absent text={NOT_KNOWN} />, false),
      figure("inputBytes", date, (row) => count(row.input.bytes)),
      figure("inputPages", date, (row) => count(row.input.pages)),
      figure("inputFiles", date, (row) => count(row.input.files)),
      figure("inputChars", date, (row) => sourced(row.input.chars)),
      figure("coreNotGet", date, core((figures) => countText(figures.notGet))),
      figure("coreStatus400OrMore", date, core((figures) => countText(figures.status400OrMore))),
      figure("coreResponseMs", date, core((figures) => `${countText(figures.responseMs)} ms`)),
    ]),
  ];
}

function jobColumns(date: string): Column<JobRow>[] {
  return [JOB_COLUMN, startColumn, SITE_COLUMN, workflowColumn(date), costColumn(date), callsColumn(date), outcomeColumn(date), coreColumn(date), ...inDetail<JobRow>([neuronsColumn(date)]), ...jobDetails(date)];
}

function reasonText(row: JobNotCompleteRow): string {
  return row.reason === "no-summary"
    ? "The job has no summary."
    : `Arden has ${plural(row.callRows, "call record", "call records")} of the job. The browser counted ${countText(row.browserEvents)}.`;
}

function notCompleteColumns(date: string): Column<JobNotCompleteRow>[] {
  return [
    JOB_COLUMN,
    startColumn,
    SITE_COLUMN,
    workflowColumn(date),
    costColumn(date),
    callsColumn(date),
    { label: "Reason", cell: reasonText },
    coreColumn(date),
    ...inDetail<JobNotCompleteRow>([
      neuronsColumn(date),
      outcomeColumn(date),
      figure("callRows", date, (row) => count(row.callRows)),
      figure("browserEvents", date, (row) => count(row.browserEvents)),
    ]),
    ...jobDetails(date),
  ];
}

function ingestionColumns(date: string): Column<IngestionJobRow>[] {
  return [
    JOB_COLUMN,
    SITE_COLUMN,
    figure("usdEstimate", date, cost),
    figure("inputPages", date, (row) => count(row.pages)),
    figure("usdPerPage", date, (row) => usd(row.usdPerPage)),
    figure("mappingUnits", date, (row) => count(row.mappingUnits)),
    figure("usdPerMappingUnit", date, (row) => usd(row.usdPerMappingUnit)),
    ...JOB_DETAILS,
    ...inDetail<IngestionJobRow>([
      figure("inputChars", date, (row) => sourced(row.chars)),
      figure("usdPer1000Chars", date, (row) => (row.usdPer1000Chars === null || row.chars === null ? usd(null) : withSource(usdText(row.usdPer1000Chars), row.chars.source))),
      figure("mappingCalls", date, (row) => count(row.mappingCalls)),
      figure("modelCallsWithNoNeurons", date, (row) => count(row.modelCallsWithNoNeurons)),
      figure("conversionsWithNoNeurons", date, (row) => count(row.conversionsWithNoNeurons)),
    ]),
  ];
}

function distributionColumns(date: string): Column<DistributionRow>[] {
  return [
    {
      label: "Cost",
      cell: (row) => (
        <>
          {row.label} <span className="usage-table__mark">{distributionMark(row, date)}</span>
        </>
      ),
    },
    { label: "Median", number: true, cell: (row) => usd(row.median) },
    { label: "95th percentile", number: true, cell: (row) => usd(row.p95) },
    figure("jobs", date, (row) => count(row.jobs)),
    figure("jobsWithBrowserSize", date, (row) => count(row.jobsWithBrowserSize)),
    figure("jobsWithUnpricedCalls", date, (row) => count(row.jobsWithUnpricedCalls)),
  ];
}
