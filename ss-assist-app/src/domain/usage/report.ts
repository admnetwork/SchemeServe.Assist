import { USAGE_PATH_PREFIX } from "./arden-record";
import type { CoreRecord } from "./core-record";
import { WORKFLOWS, type BrowserInputKind, type ConversionEvent, type JobOutcome, type JobSummaryEvent, type ModelCallEvent, type UsageEvent, type Workflow } from "./event";
import { RATES, USD_PER_1000_NEURONS, type RatedModel } from "./rates";

// The tables of the usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page, steps 6 and 8).
// Pure code: the caller reads the rows and checks them. The rows come from the Arden of one environment.

// The class of a figure (spec, Who measures each number, rule 5). null marks a figure that is not a cost or a load.
export type FigureClass = "cloudflare-ai" | "core-load";
// measured: the Worker, the platform, or Core measured it. browser: the browser reported it.
export type FigureSource = "measured" | "browser";
// in-result: each result names its own source, because a measured figure wins over a reported one.
// computed: code works the figure out from measured figures and the rate table.
export type FigureMark = { class: FigureClass | null; source: FigureSource | "in-result"; value?: "computed" | "estimate" };

// The marks of each figure. The page and the CSV read them from here, so that both show the same marks.
// The browser makes the job id and decides when a job ends. So the count of jobs is a figure of the browser.
export const FIGURE_MARKS = {
  jobs: { class: null, source: "browser" },
  jobsNotComplete: { class: null, source: "browser" },
  modelCalls: { class: "cloudflare-ai", source: "measured" },
  conversions: { class: "cloudflare-ai", source: "measured" },
  tokensIn: { class: "cloudflare-ai", source: "measured" },
  tokensOut: { class: "cloudflare-ai", source: "measured" },
  neurons: { class: "cloudflare-ai", source: "measured", value: "computed" },
  usdEstimate: { class: "cloudflare-ai", source: "measured", value: "estimate" },
  modelCallsWithNoNeurons: { class: "cloudflare-ai", source: "measured" },
  conversionsWithNoNeurons: { class: "cloudflare-ai", source: "measured" },
  jobsWithNoModelCall: { class: null, source: "browser" },
  model: { class: null, source: "measured" },
  // The source is workflowSource of the job. The workflow of a site row is measured for its calls.
  workflow: { class: null, source: "in-result" },
  // The counts of jobs beside a distribution.
  jobsWithBrowserSize: { class: null, source: "browser" },
  jobsWithUnpricedCalls: { class: null, source: "browser" },
  outcome: { class: null, source: "browser" },
  callRows: { class: null, source: "measured" },
  browserEvents: { class: null, source: "browser" },
  inputKind: { class: null, source: "browser" },
  inputBytes: { class: null, source: "browser" },
  inputPages: { class: null, source: "browser" },
  inputFiles: { class: null, source: "browser" },
  // The source is chars.source of the job.
  inputChars: { class: null, source: "in-result" },
  mappingUnits: { class: null, source: "measured" },
  mappingCalls: { class: null, source: "measured" },
  usdPerPage: { class: "cloudflare-ai", source: "browser", value: "estimate" },
  usdPer1000Chars: { class: "cloudflare-ai", source: "in-result", value: "estimate" },
  usdPerMappingUnit: { class: "cloudflare-ai", source: "measured", value: "estimate" },
  coreRecords: { class: "core-load", source: "measured" },
  coreNotGet: { class: "core-load", source: "measured" },
  coreStatus400OrMore: { class: "core-load", source: "measured" },
  coreResponseMs: { class: "core-load", source: "measured" },
} as const satisfies Readonly<Record<string, FigureMark>>;

export type FigureName = keyof typeof FIGURE_MARKS;

// The figures of a group of calls.
export type CallFigures = {
  modelCalls: number;
  conversions: number;
  // The tokens of the model calls only. The token count of a conversion is the size of its text, and no model made it.
  // null when there are model calls and none has that token count: the count is then not known, and it is not zero.
  tokensIn: number | null;
  tokensOut: number | null;
  // The sum over the calls that have neurons. null when there are calls and none has neurons: the cost is then not
  // known, and it is not zero. A conversion can use a model that costs neurons, so it follows the same rule.
  neurons: number | null;
  usdEstimate: number | null;
  // The calls that the sum leaves out. Show them beside the cost. The cost of such a call is not known.
  // A conversion never has neurons (spec, The usage event).
  modelCallsWithNoNeurons: number;
  conversionsWithNoNeurons: number;
};

// The figures of a group of model calls, by the rules of CallFigures. No conversion is in them.
export type ModelFigures = Omit<CallFigures, "conversions" | "conversionsWithNoNeurons">;
export type ModelRow = { model: RatedModel } & ModelFigures;

// jobs includes the jobs that are not complete. A job counts once, under its own workflow. A call counts under the
// workflow of the call, also when it has no job or when its job is not complete.
export type SiteWorkflowRow = { siteId: number; workflow: Workflow; jobs: number; jobsNotComplete: number } & CallFigures;

export type SourcedNumber = { value: number; source: FigureSource };

// null marks a size that no row gave.
export type JobInput = {
  kind: BrowserInputKind | null;
  bytes: number | null;
  pages: number | null;
  files: number | null;
  chars: SourcedNumber | null;
};

export type CoreFigures = { records: number; notGet: number; status400OrMore: number; responseMs: number };

export type JobRow = {
  jobId: string;
  siteId: number;
  userId: number;
  workflow: Workflow;
  workflowSource: FigureSource;
  // The start of the first row of the job.
  startedAt: string;
  // null when the job has no summary.
  outcome: JobOutcome | null;
  input: JobInput;
  // null: the page did not count the Core calls of this job yet. Zero records is a different result.
  core: CoreFigures | null;
} & CallFigures;

// browserEvents is null when the job has no summary.
export type JobNotCompleteRow = JobRow & { reason: "no-summary" | "missing-calls"; callRows: number; browserEvents: number | null };

// A ratio is null when its size is absent or zero, or when the cost is not known.
export type IngestionJobRow = {
  jobId: string;
  siteId: number;
  userId: number;
  usdEstimate: number | null;
  pages: number | null;
  chars: SourcedNumber | null;
  // The map-submission calls with the outcome ok. An event names no unit, so this is the closest measured count.
  // It leaves out a unit that failed twice. It counts a unit twice when the browser could not read the first reply.
  mappingUnits: number;
  // Each map-submission call, the retries included. When it is more than mappingUnits, a call failed.
  mappingCalls: number;
  usdPerPage: number | null;
  usdPer1000Chars: number | null;
  usdPerMappingUnit: number | null;
  modelCalls: number;
  modelCallsWithNoNeurons: number;
  conversionsWithNoNeurons: number;
};

export type Distribution = {
  // The jobs that have the figure and at least one model call. The median and the percentile use only these jobs.
  jobs: number;
  // The jobs of them whose size the browser reported.
  jobsWithBrowserSize: number;
  // The jobs of them with a model call that has no neurons. Their figure is lower than or equal to the true cost.
  jobsWithUnpricedCalls: number;
  median: number | null;
  p95: number | null;
};

export type UsageReport = {
  // The events that the tables use: each event id one time, in the order of the start. The CSV writes them, so that its
  // records add up to its sums.
  events: UsageEvent[];
  // The cost of each model that has a call, in the order of the rate table. A person compares these neurons with the
  // Workers AI dashboard (spec, Success criteria, item 10).
  models: {
    rows: ModelRow[];
    // The figures of all the model calls, over every site of the report.
    total: ModelFigures;
    // The conversions of the report. They are not in the rows or in the total, because their cost is not known.
    conversions: number;
  };
  siteWorkflows: SiteWorkflowRow[];
  // The complete jobs only.
  jobs: JobRow[];
  jobsNotComplete: JobNotCompleteRow[];
  // The complete ingestion jobs only.
  ingestion: {
    jobs: IngestionJobRow[];
    // The jobs of the list that the distributions leave out, because they made no model call. An ingestion that stops
    // before its first model call would pull the median to zero.
    jobsWithNoModelCall: number;
    usdPerJob: Distribution;
    usdPerPage: Distribution;
    usdPer1000Chars: Distribution;
    usdPerMappingUnit: Distribution;
  };
  rates: {
    usdPer1000Neurons: number;
    // The date of the rate table that holds the USD price.
    priceDate: string;
    // The dates of the rate tables that gave the neurons of the calls, from the oldest.
    eventRateDates: string[];
    mixedRateDates: boolean;
  };
};

export type UsageReportInput = {
  // Events that checkUsageEvent accepted.
  events: readonly UsageEvent[];
  // countedJobIds names the jobs whose Core records the page read. A job in it with no record has zero records.
  core?: { countedJobIds: readonly string[]; records: readonly CoreRecord[] };
};

type CallEvent = ModelCallEvent | ConversionEvent;
type Job = { jobId: string; siteId: number; userId: number; calls: CallEvent[]; summary: JobSummaryEvent | null; browserEvents: number; startedAt: string };

export function usageReport({ events, core }: UsageReportInput): UsageReport {
  const rows = uniqueSorted(events, (event) => event.eventId);
  const calls = rows.filter(isCall);
  const coreOf = coreCounter(core);

  const complete: JobRow[] = [];
  const notComplete: JobNotCompleteRow[] = [];
  const ingestionJobs: IngestionJobRow[] = [];
  for (const job of jobsOf(rows)) {
    const row = jobRow(job, coreOf(job));
    const callRows = job.calls.length;
    if (job.summary === null) {
      notComplete.push({ ...row, reason: "no-summary", callRows, browserEvents: null });
    } else if (callRows < job.browserEvents) {
      notComplete.push({ ...row, reason: "missing-calls", callRows, browserEvents: job.browserEvents });
    } else {
      complete.push(row);
      if (row.workflow === "ingestion") ingestionJobs.push(ingestionRow(row, job.calls));
    }
  }

  const withModelCall = ingestionJobs.filter((job) => job.modelCalls > 0);
  const eventRateDates = [...new Set(calls.map((call) => call.rates))].sort();
  return {
    events: rows,
    models: modelTable(calls),
    siteWorkflows: siteWorkflowRows(calls, complete, notComplete),
    jobs: complete,
    jobsNotComplete: notComplete,
    ingestion: {
      jobs: ingestionJobs,
      jobsWithNoModelCall: ingestionJobs.length - withModelCall.length,
      usdPerJob: distribution(withModelCall, (job) => job.usdEstimate, () => false),
      usdPerPage: distribution(withModelCall, (job) => job.usdPerPage, () => true),
      usdPer1000Chars: distribution(withModelCall, (job) => job.usdPer1000Chars, (job) => job.chars?.source === "browser"),
      usdPerMappingUnit: distribution(withModelCall, (job) => job.usdPerMappingUnit, () => false),
    },
    rates: { usdPer1000Neurons: USD_PER_1000_NEURONS, priceDate: RATES.date, eventRateDates, mixedRateDates: eventRateDates.length > 1 },
  };
}

// The percentile of a list, with linear interpolation between the two nearest values. For n values in ascending order,
// the position is share × (n - 1), counted from 0. It is the method of PERCENTILE.INC in Excel, so a person can check
// the figure from the CSV. At a share of 0.5 it gives the usual median. An empty list gives null.
export function percentile(values: readonly number[], share: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = share * (sorted.length - 1);
  const below = Math.floor(position);
  const low = sorted[below];
  const high = sorted[Math.min(below + 1, sorted.length - 1)];
  return low + (high - low) * (position - below);
}

function isCall(event: UsageEvent): event is CallEvent {
  return event.kind !== "job-summary";
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Sorts the rows by start and id, and keeps the first row of each id. The sort comes first, so that a sum of fractions
// does not depend on the order of the input. The JSON decides only between two different rows with one id.
function uniqueSorted<Row extends { startedAt: string }>(rows: readonly Row[], idOf: (row: Row) => string): Row[] {
  const keyed = rows.map((row) => ({ row, id: idOf(row).toLowerCase(), json: JSON.stringify(row) }));
  keyed.sort((a, b) => compareText(a.row.startedAt, b.row.startedAt) || compareText(a.id, b.id) || compareText(a.json, b.json));
  const seen = new Set<string>();
  return keyed.filter(({ id }) => !seen.has(id) && seen.add(id)).map(({ row }) => row);
}

// The jobs of the rows, in the order of their first row. A job is one job id of one site and one user. The browser
// chooses the job id, so a person could send the id of the job of another person.
function jobsOf(rows: readonly UsageEvent[]): Job[] {
  const jobs = new Map<string, Job>();
  for (const event of rows) {
    if (event.jobId === undefined) continue;
    const jobId = event.jobId.toLowerCase();
    const key = `${event.siteId}|${event.userId}|${jobId}`;
    const job = jobs.get(key) ?? { jobId, siteId: event.siteId, userId: event.userId, calls: [], summary: null, browserEvents: 0, startedAt: event.startedAt };
    jobs.set(key, job);
    if (isCall(event)) {
      job.calls.push(event);
      continue;
    }
    // The last summary to end wins. The largest browserEvents of all the summaries is the check for lost calls.
    if (job.summary === null || event.endedAt >= job.summary.endedAt) job.summary = event;
    job.browserEvents = Math.max(job.browserEvents, event.browserEvents);
  }
  return [...jobs.values()].sort(
    (a, b) => compareText(a.startedAt, b.startedAt) || a.siteId - b.siteId || a.userId - b.userId || compareText(a.jobId, b.jobId),
  );
}

function jobRow(job: Job, core: CoreFigures | null): JobRow {
  return {
    jobId: job.jobId,
    siteId: job.siteId,
    userId: job.userId,
    ...workflowOf(job),
    startedAt: job.startedAt,
    outcome: job.summary?.outcome ?? null,
    input: inputOf(job),
    ...figuresOf(job.calls),
    core,
  };
}

// The workflow of a call is measured, and the workflow of a summary is reported. So the summary decides only when the
// job has no calls, or when a call of the job has that workflow too. Otherwise the first call decides.
function workflowOf({ calls, summary }: Job): { workflow: Workflow; workflowSource: FigureSource } {
  const reported = summary?.workflow;
  if (reported !== undefined && calls.length === 0) return { workflow: reported, workflowSource: "browser" };
  const measured = calls.find((call) => call.workflow === reported) ?? calls[0];
  return { workflow: measured.workflow, workflowSource: "measured" };
}

// The size in the summary wins. Without it, the last call that has the size wins, because the browser can learn a size
// after the first call. submissionChars is the largest count that the Worker measured in a call of the job.
function inputOf({ calls, summary }: Job): JobInput {
  const newestFirst: UsageEvent[] = [...(summary === null ? [] : [summary]), ...[...calls].reverse()];
  const reported = <Field extends "browserInputKind" | "browserInputBytes" | "browserInputPages" | "browserInputFiles" | "browserInputChars">(field: Field) =>
    newestFirst.find((event) => event[field] !== undefined)?.[field] ?? null;
  const measured = calls.flatMap((call) => call.submissionChars ?? []);
  const reportedChars = reported("browserInputChars");
  let chars: SourcedNumber | null = null;
  if (measured.length > 0) chars = { value: Math.max(...measured), source: "measured" };
  else if (reportedChars !== null) chars = { value: reportedChars, source: "browser" };
  return { kind: reported("browserInputKind"), bytes: reported("browserInputBytes"), pages: reported("browserInputPages"), files: reported("browserInputFiles"), chars };
}

function figuresOf(calls: readonly CallEvent[]): CallFigures {
  const modelCalls = calls.filter((call) => call.kind === "model-call");
  const conversions = calls.filter((call) => call.kind === "conversion");
  const neurons = knownSum(calls.map((call) => call.neurons));
  return {
    modelCalls: modelCalls.length,
    conversions: conversions.length,
    tokensIn: knownSum(modelCalls.map((call) => call.promptTokens)),
    tokensOut: knownSum(modelCalls.map((call) => call.completionTokens)),
    neurons,
    usdEstimate: neurons === null ? null : (neurons / 1000) * USD_PER_1000_NEURONS,
    modelCallsWithNoNeurons: modelCalls.filter((call) => call.neurons === undefined).length,
    conversionsWithNoNeurons: conversions.filter((call) => call.neurons === undefined).length,
  };
}

function modelFiguresOf(calls: readonly ModelCallEvent[]): ModelFigures {
  const { modelCalls, tokensIn, tokensOut, neurons, usdEstimate, modelCallsWithNoNeurons } = figuresOf(calls);
  return { modelCalls, tokensIn, tokensOut, neurons, usdEstimate, modelCallsWithNoNeurons };
}

function modelTable(calls: readonly CallEvent[]): UsageReport["models"] {
  const modelCalls = calls.filter((call) => call.kind === "model-call");
  // The event check accepts only a model of the rate table, so each call is in a row.
  const rows = (Object.keys(RATES.models) as RatedModel[]).flatMap((model) => {
    const ofModel = modelCalls.filter((call) => call.model === model);
    return ofModel.length === 0 ? [] : [{ model, ...modelFiguresOf(ofModel) }];
  });
  return { rows, total: modelFiguresOf(modelCalls), conversions: calls.length - modelCalls.length };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

// The sum of the known values. No calls give 0. Calls with no known value give null.
function knownSum(values: readonly (number | undefined)[]): number | null {
  const known = values.flatMap((value) => value ?? []);
  return values.length > 0 && known.length === 0 ? null : sum(known);
}

// The rows in the order of the site id, and then of the WORKFLOWS list.
function siteWorkflowRows(calls: readonly CallEvent[], complete: readonly JobRow[], notComplete: readonly JobNotCompleteRow[]): SiteWorkflowRow[] {
  const siteIds = [...new Set([...calls, ...complete, ...notComplete].map((row) => row.siteId))].sort((a, b) => a - b);
  return siteIds.flatMap((siteId) =>
    WORKFLOWS.flatMap((workflow) => {
      const inGroup = (row: { siteId: number; workflow: Workflow }) => row.siteId === siteId && row.workflow === workflow;
      const groupCalls = calls.filter(inGroup);
      const jobsNotComplete = notComplete.filter(inGroup).length;
      const jobs = complete.filter(inGroup).length + jobsNotComplete;
      return groupCalls.length === 0 && jobs === 0 ? [] : [{ siteId, workflow, jobs, jobsNotComplete, ...figuresOf(groupCalls) }];
    }),
  );
}

function ingestionRow(row: JobRow, calls: readonly CallEvent[]): IngestionJobRow {
  const mapping = calls.filter((call) => call.task === "map-submission");
  const mappingUnits = mapping.filter((call) => call.outcome === "ok").length;
  const { usdEstimate, input } = row;
  return {
    jobId: row.jobId,
    siteId: row.siteId,
    userId: row.userId,
    usdEstimate,
    pages: input.pages,
    chars: input.chars,
    mappingUnits,
    mappingCalls: mapping.length,
    usdPerPage: ratio(usdEstimate, input.pages),
    usdPer1000Chars: ratio(usdEstimate, input.chars === null ? null : input.chars.value / 1000),
    usdPerMappingUnit: ratio(usdEstimate, mappingUnits),
    modelCalls: row.modelCalls,
    modelCallsWithNoNeurons: row.modelCallsWithNoNeurons,
    conversionsWithNoNeurons: row.conversionsWithNoNeurons,
  };
}

function ratio(cost: number | null, size: number | null): number | null {
  return cost === null || size === null || size === 0 ? null : cost / size;
}

function distribution(jobs: readonly IngestionJobRow[], figureOf: (job: IngestionJobRow) => number | null, hasBrowserSize: (job: IngestionJobRow) => boolean): Distribution {
  const figures = jobs.flatMap((job) => {
    const value = figureOf(job);
    return value === null ? [] : [{ job, value }];
  });
  const values = figures.map(({ value }) => value);
  return {
    jobs: figures.length,
    jobsWithBrowserSize: figures.filter(({ job }) => hasBrowserSize(job)).length,
    jobsWithUnpricedCalls: figures.filter(({ job }) => job.modelCallsWithNoNeurons > 0).length,
    median: percentile(values, 0.5),
    p95: percentile(values, 0.95),
  };
}

// Gives the Core figures of a job, or null for a job that the page did not count yet. A record counts only with the job
// id, the site, and the user of the job. So a person cannot add calls to the job of another person (spec, The SchemeServe
// calls of a job). The match comes before the check for a repeated id, so a record of another user hides no record.
function coreCounter(core: UsageReportInput["core"]): (job: Job) => CoreFigures | null {
  const counted = new Set(core?.countedJobIds.map((id) => id.toLowerCase()));
  const byJobId = new Map<string, CoreRecord[]>();
  for (const record of core?.records ?? []) {
    if (record.path.startsWith(USAGE_PATH_PREFIX)) continue;
    const id = record.correlationId.toLowerCase();
    const group = byJobId.get(id);
    if (group === undefined) byJobId.set(id, [record]);
    else group.push(record);
  }
  return (job) => {
    if (!counted.has(job.jobId)) return null;
    const ofJob = (byJobId.get(job.jobId) ?? []).filter((record) => record.siteId === job.siteId && record.userId === job.userId);
    const records = uniqueSorted(ofJob, (record) => record.messageId);
    return {
      records: records.length,
      notGet: records.filter((record) => record.method.toUpperCase() !== "GET").length,
      status400OrMore: records.filter((record) => record.statusCode >= 400).length,
      responseMs: sum(records.map((record) => Date.parse(record.endedAt) - Date.parse(record.startedAt))),
    };
  };
}
