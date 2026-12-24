import { memo, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { FetchLike } from "../../client/auth";
import { isAdmSuperUser } from "../../client/claims";
import type { LogGap } from "../../client/logs";
import type { Session } from "../../client/session";
import type { CallFigures, CoreFigures, Distribution, FigureName, FigureSource, IngestionJobRow, JobNotCompleteRow, JobRow, ModelFigures, ModelRow, SiteWorkflowRow, SourcedNumber, UsageReport } from "../../domain/usage/report";
import { EnvTag } from "../EnvTag";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { countText, FIGURE_LABELS, markText, NOT_KNOWN, SOURCE_TEXT, usdText } from "./usage-figures";
import { checkPeriod, defaultPeriod, MAX_PERIOD_DAYS } from "./usage-period";
import { NEEDS_SUPER_USER, useUsageReport, type CoreCount, type UsageReady, type UsageState } from "./useUsageReport";

// The usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page). It shows what the model calls of
// Assist cost, and the load of each job on Core. It reads the log records of the environment of the session, and it
// writes nothing. useUsageReport holds the rows in memory.

export const USAGE_TEXT = {
  title: "Usage",
  needsSuperUser: NEEDS_SUPER_USER,
  lead: "This page shows the cost of the model calls of Assist, and the load of each job on Core. It writes nothing.",
  period: `Each day is a UTC day. The page reads one day at a time, and at most ${MAX_PERIOD_DAYS} days.`,
  empty: "There are no usage records in this period.",
  noneRead: "The page could read no usage record of this period, so the cost is not known.",
  statusNotWhole: "The read is not whole. The page gives the reason.",
  notWhole: "The read is not whole. The true cost can be higher than the figures.",
  notComplete: "More than 1 job in 100 is not complete. Do not use this period to set a price before you know the cause.",
  marks:
    "The head of each column gives the class and the source of its figure. The site, the user, and the times are measured. The browser makes each job id.",
  noNeurons: "A call with no neurons has no known cost, so the cost leaves it out. A conversion never has neurons.",
  models: "Cost for each model",
  modelsNote: "The total is over each site of the report.",
  noModels: "No model call is in this period.",
  siteWorkflows: "Cost for each site and workflow",
  siteWorkflowsNote: "A call with no job is not in the tables of jobs. The workflow of a call is measured. The browser reports the workflow of a job with no call.",
  jobs: "Complete jobs",
  noJobs: "No job of this period is complete.",
  distributions: "Ingestion cost distributions",
  distributionsNote:
    "The figures are for the complete ingestion jobs with a model call. The cost is measured. The size can come from the browser. Some jobs have a model call of unknown cost. Their figure can be lower than the true cost.",
  noIngestion: "No ingestion job of this period is complete.",
  ingestionJobs: "Ingestion jobs",
  mappingUnits:
    "The count of mapping units is approximate. It is the count of mapping calls that passed. It leaves out a unit that failed, and it can count a unit twice after a new try.",
  notCompleteJobs: "Jobs that are not complete",
  notCompleteNote:
    "The complete jobs and the ingestion figures leave these jobs out. The cost for each model, and for each site and workflow, includes their calls. A job that still runs, or that crosses the start or the end of the period, can also show here.",
  core: "Load on Core",
  count: "Count Core calls",
  coreNote:
    "The Core records of a job are load on Core. They are not a Cloudflare cost. One call of the browser can give more than one record. The count is a heavy read, so it starts only when you select the button.",
  notCounted: "not counted",
} as const;

// The limit of the spec (Limits, item 2): at most 1 job in 100 is not complete.
const NOT_COMPLETE_LIMIT = 0.01;

type UsagePageProps = { session: Session; fetch: FetchLike; onSessionEnded: () => void };

export function UsagePage(props: UsagePageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The focus goes to the heading when the page opens, so a keyboard user starts at the top of the page.
  useEffect(() => heading.current?.focus(), []);
  const { identity } = props.session;
  return (
    <article className="proposal usage">
      <header className="proposal__header">
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {USAGE_TEXT.title}
        </h1>
        <EnvTag environment={identity.environment} />
      </header>
      {isAdmSuperUser(identity.accessGroup) ? <UsageReads {...props} /> : <p className="banner banner--stop">{USAGE_TEXT.needsSuperUser}</p>}
    </article>
  );
}

function UsageReads(props: UsagePageProps) {
  const { state, report, search, countCore } = useUsageReport(props);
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
      {state.status === "ready" && report && <ReportView ready={state} report={report} onCount={() => void countCore()} />}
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

function isWhole({ gaps, unmatched }: UsageReady): boolean {
  return gaps.length === 0 && unmatched === 0;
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

function gapText({ from, reason, received, total }: LogGap): string {
  if (reason === "empty-page") return `${from}: Arden gave ${received} of ${total} rows.`;
  if (reason === "repeated-row") return `${from}: Arden gave a row twice, so another row can be absent.`;
  return `${from}: the number of rows changed during the read. Do the search again.`;
}

function ReportView({ ready, report, onCount }: { ready: UsageReady; report: UsageReport; onCount: () => void }) {
  const { query, unmatched, gaps } = ready;
  const { rates } = report;
  const jobs = report.jobs.length + report.jobsNotComplete.length;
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
        {unmatched > 0 && (
          <p className="banner banner--unknown-outcome usage__line">
            {plural(unmatched, "usage row does", "usage rows do")} not have the form that Assist expects. The page cannot read such a row, so it is not in the figures. The true
            cost can be higher.
          </p>
        )}
        {jobs > 0 && report.jobsNotComplete.length / jobs > NOT_COMPLETE_LIMIT && <p className="banner banner--unknown-outcome usage__line">{USAGE_TEXT.notComplete}</p>}
        {rates.mixedRateDates && (
          <p className="banner banner--unknown-outcome usage__line">
            The calls of this period used more than one rate table: {rates.eventRateDates.join(", ")}. Two calls with the same tokens can have different costs.
          </p>
        )}
        {ready.events.length === 0 ? (
          <p className="proposal-part__text">{isWhole(ready) ? USAGE_TEXT.empty : USAGE_TEXT.noneRead}</p>
        ) : (
          <>
            <p className="compare__note">{USAGE_TEXT.marks}</p>
            <p className="compare__note">
              USD is an estimate. It is the neurons at ${rates.usdPer1000Neurons} for each 1,000 neurons, from the rate table of {rates.priceDate}. {USAGE_TEXT.noNeurons}
            </p>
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

function coreText({ run, countedJobIds }: CoreCount, jobs: number): string {
  const counted = `The page has the Core calls of ${countedJobIds.length} of ${plural(jobs, "job", "jobs")}.`;
  switch (run.status) {
    case "idle":
      return "";
    case "reading":
      return `Assist is reading the Core records of ${plural(run.total, "job", "jobs")}.`;
    case "failed":
      return `The count stopped. ${run.reason} ${counted}`;
    case "done":
      return counted;
  }
}

function CorePart({ core, jobs, onCount }: { core: CoreCount; jobs: number; onCount: () => void }) {
  const titleId = useId();
  const { run } = core;
  const off = run.status === "reading" || core.countedJobIds.length === jobs;
  const text = coreText(core, jobs);
  const jobsNotWhole = new Set(core.gaps.flatMap((gap) => gap.jobIds ?? [])).size;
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
      {jobsNotWhole > 0 && (
        <p className="banner banner--unknown-outcome usage__line">
          The count of {plural(jobsNotWhole, "job", "jobs")} is not whole, because Arden did not give each row. The page shows such a job as not counted. Select {USAGE_TEXT.count} to
          read it again.
        </p>
      )}
      {core.unmatched > 0 && (
        <p className="compare__note">
          {plural(core.unmatched, "row", "rows")} of the Core search did not have the form of an API call, so the page does not count {core.unmatched === 1 ? "it" : "them"}. The status
          row of a background task has no method, so such a row is usual.
        </p>
      )}
    </section>
  );
}

type Column<Row> = {
  label: string;
  // The class and the source of the figure.
  mark?: string;
  number?: boolean;
  cell: (row: Row) => ReactNode;
};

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

// A table with its title and its note. A wide table scrolls in its own area, and the area takes the keyboard focus.
function TablePart<Row>({ title, note, columns, rows, keyOf, empty, children }: TablePartProps<Row>) {
  const titleId = useId();
  const [first, ...others] = columns;
  return (
    <section className="proposal-part" aria-labelledby={titleId}>
      <h2 id={titleId} className="proposal-part__title">
        {title}
      </h2>
      {rows.length === 0 && empty !== undefined ? <p className="proposal-part__text">{empty}</p> : note !== undefined && <p className="compare__note">{note}</p>}
      {children}
      {rows.length > 0 && first !== undefined && (
        <div className="usage-table" role="region" aria-label={`${title}, table`} tabIndex={0}>
          <table aria-labelledby={titleId}>
            <thead>
              <tr>
                {columns.map(({ label, mark, number }) => (
                  <th key={label} scope="col" className={number ? "usage-table__number" : undefined}>
                    <span data-label>{label}</span>
                    {mark !== undefined && <span className="usage-table__mark"> {mark}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={keyOf(row)}>
                  <th scope="row">{first.cell(row)}</th>
                  {others.map(({ label, number, cell }) => (
                    <td key={label} className={number ? "usage-table__number" : undefined}>
                      {cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

const JOB_ID_COLUMNS: readonly Column<JobId>[] = [
  { label: "Job id", cell: (row) => <span className="mono">{row.jobId}</span> },
  { label: "Site id", number: true, cell: (row) => row.siteId },
  { label: "User id", number: true, cell: (row) => row.userId },
];

// The cost comes first, with the counts of the calls that it leaves out, near the start of a wide table.
function costColumns(date: string): Column<ModelFigures>[] {
  return [
    figure("usdEstimate", date, (row) => usd(row.usdEstimate)),
    figure("modelCallsWithNoNeurons", date, (row) => count(row.modelCallsWithNoNeurons)),
  ];
}

function countColumns(date: string): Column<ModelFigures>[] {
  return [
    figure("modelCalls", date, (row) => count(row.modelCalls)),
    figure("tokensIn", date, (row) => count(row.tokensIn)),
    figure("tokensOut", date, (row) => count(row.tokensOut)),
  ];
}

function neuronsColumn(date: string): Column<ModelFigures> {
  return figure("neurons", date, (row) => count(row.neurons));
}

function callColumns(date: string): Column<CallFigures>[] {
  return [
    ...costColumns(date),
    figure("conversionsWithNoNeurons", date, (row) => count(row.conversionsWithNoNeurons)),
    neuronsColumn(date),
    ...countColumns(date),
    figure("conversions", date, (row) => count(row.conversions)),
  ];
}

// A null model marks the total row.
type ModelTableRow = Omit<ModelRow, "model"> & { model: ModelRow["model"] | null };

function modelColumns(date: string): Column<ModelTableRow>[] {
  return [
    figure("model", date, (row) => (row.model === null ? <strong>Total</strong> : <span className="mono">{row.model}</span>), false),
    neuronsColumn(date),
    ...costColumns(date),
    ...countColumns(date),
  ];
}

function siteColumns(date: string): Column<SiteWorkflowRow>[] {
  return [
    { label: "Site id", cell: (row) => row.siteId },
    // The source of the workflow is in the note of the table.
    { label: FIGURE_LABELS.workflow, cell: (row) => nameText(row.workflow) },
    figure("jobs", date, (row) => count(row.jobs)),
    figure("jobsNotComplete", date, (row) => count(row.jobsNotComplete)),
    ...callColumns(date),
  ];
}

// A job that the page did not count yet shows "not counted". A job with no record shows 0.
function core(read: (figures: CoreFigures) => string): (row: JobRow) => ReactNode {
  return (row) => (row.core === null ? <Absent text={USAGE_TEXT.notCounted} /> : read(row.core));
}

function jobColumns(date: string): Column<JobRow>[] {
  return [
    ...JOB_ID_COLUMNS,
    figure("workflow", date, (row) => withSource(nameText(row.workflow), row.workflowSource), false),
    ...callColumns(date),
    { label: "Start (UTC)", cell: (row) => row.startedAt.slice(0, 19).replace("T", " ") },
    figure("outcome", date, (row) => (row.outcome === null ? <Absent text={NOT_KNOWN} /> : nameText(row.outcome)), false),
    figure("inputKind", date, (row) => row.input.kind ?? <Absent text={NOT_KNOWN} />, false),
    figure("inputBytes", date, (row) => count(row.input.bytes)),
    figure("inputPages", date, (row) => count(row.input.pages)),
    figure("inputFiles", date, (row) => count(row.input.files)),
    figure("inputChars", date, (row) => sourced(row.input.chars)),
    figure("coreRecords", date, core((figures) => countText(figures.records))),
    figure("coreNotGet", date, core((figures) => countText(figures.notGet))),
    figure("coreStatus400OrMore", date, core((figures) => countText(figures.status400OrMore))),
    figure("coreResponseMs", date, core((figures) => `${countText(figures.responseMs)} ms`)),
  ];
}

function reasonText(row: JobNotCompleteRow): string {
  return row.reason === "no-summary"
    ? "The job has no summary."
    : `Arden has ${plural(row.callRows, "call record", "call records")} of the job. The browser counted ${countText(row.browserEvents)}.`;
}

function notCompleteColumns(date: string): Column<JobNotCompleteRow>[] {
  const [jobId, ...others] = jobColumns(date);
  return [
    jobId,
    { label: "Reason", cell: reasonText },
    figure("callRows", date, (row) => count(row.callRows)),
    figure("browserEvents", date, (row) => count(row.browserEvents)),
    ...others,
  ];
}

function ingestionColumns(date: string): Column<IngestionJobRow>[] {
  return [
    ...JOB_ID_COLUMNS,
    figure("usdEstimate", date, (row) => usd(row.usdEstimate)),
    figure("modelCallsWithNoNeurons", date, (row) => count(row.modelCallsWithNoNeurons)),
    figure("conversionsWithNoNeurons", date, (row) => count(row.conversionsWithNoNeurons)),
    figure("inputPages", date, (row) => count(row.pages)),
    figure("usdPerPage", date, (row) => usd(row.usdPerPage)),
    figure("inputChars", date, (row) => sourced(row.chars)),
    figure("usdPer1000Chars", date, (row) => (row.usdPer1000Chars === null || row.chars === null ? usd(null) : withSource(usdText(row.usdPer1000Chars), row.chars.source))),
    figure("mappingUnits", date, (row) => count(row.mappingUnits)),
    figure("mappingCalls", date, (row) => count(row.mappingCalls)),
    figure("usdPerMappingUnit", date, (row) => usd(row.usdPerMappingUnit)),
  ];
}

type DistributionRow = Distribution & { figure: FigureName; label: string };

function distributionRows(ingestion: UsageReport["ingestion"]): DistributionRow[] {
  return [
    { figure: "usdEstimate", label: "USD for each job", ...ingestion.usdPerJob },
    { figure: "usdPerPage", label: FIGURE_LABELS.usdPerPage, ...ingestion.usdPerPage },
    { figure: "usdPer1000Chars", label: FIGURE_LABELS.usdPer1000Chars, ...ingestion.usdPer1000Chars },
    { figure: "usdPerMappingUnit", label: FIGURE_LABELS.usdPerMappingUnit, ...ingestion.usdPerMappingUnit },
  ];
}

function distributionColumns(date: string): Column<DistributionRow>[] {
  return [
    {
      label: "Cost",
      cell: (row) => (
        <>
          {row.label} <span className="usage-table__mark">{row.figure === "usdPer1000Chars" ? charsMark(row, date) : markText(row.figure, date)}</span>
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

// The character counts of the jobs can have two sources. The row then names both.
function charsMark({ jobs, jobsWithBrowserSize }: DistributionRow, date: string): string {
  const sources = [...(jobsWithBrowserSize < jobs ? [SOURCE_TEXT.measured] : []), ...(jobsWithBrowserSize > 0 ? [SOURCE_TEXT.browser] : [])];
  return markText("usdPer1000Chars", date).replace("source in each row", sources.length > 0 ? sources.join(" and ") : NOT_KNOWN);
}
