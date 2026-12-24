import type { UsageQuery } from "../../client/logs";
import type { EnvironmentName } from "../../domain/environments";
import type { UsageEvent } from "../../domain/usage/event";
import { FIGURE_MARKS, type CallFigures, type FigureMark, type FigureName, type FigureSource, type JobRow, type ModelFigures, type SourcedNumber, type UsageReport } from "../../domain/usage/report";
import { FIGURE_LABELS, markWords, NOT_KNOWN, SOURCE_TEXT } from "./usage-figures";
import {
  coreGapText,
  coreText,
  coreUnmatchedText,
  countedText,
  distributionMark,
  distributionRows,
  gapText,
  isOverNotCompleteLimit,
  mixedRatesText,
  priceText,
  unmatchedText,
  USAGE_TEXT,
} from "./usage-text";
import type { UsageReady } from "./useUsageReport";

// The CSV of the usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page, step 9). Pure code.
// The file is one table with one head, so a filter of Excel works on all of it. The first column names the table of the
// page that a row comes from. Each file has the same columns in the same order, so a person can put the rows of several
// environments below each other. The figures come from the report that the page shows. A number keeps each digit.
//
// The file holds ids, counts, times, and names of closed lists only. It leaves out the host of an event, because a host
// is not from a closed list. It also leaves out the route, because the kind gives it.

const BOM = "\uFEFF";
const LINE_END = "\r\n";

type Cell = string | number | undefined;
// A column with no mark holds no figure: it says what the row is, or it gives the source of another column.
type Column = { label: string; mark?: FigureMark };

const MEASURED: FigureMark = { class: null, source: "measured" };
const BROWSER: FigureMark = { class: null, source: "browser" };
const CLOUDFLARE: FigureMark = { class: "cloudflare-ai", source: "measured" };
const COST_OF_ROW: FigureMark = { class: "cloudflare-ai", source: "in-result", value: "estimate" };

function figure(name: FigureName, label: string = FIGURE_LABELS[name]): Column {
  return { label, mark: FIGURE_MARKS[name] };
}

type ExtraColumn =
  | "table"
  | "environment"
  | "item"
  | "value"
  | "siteId"
  | "userId"
  | "jobId"
  | "workflowSource"
  | "median"
  | "p95"
  | "costSource"
  | "startedAt"
  | "endedAt"
  | "reason"
  | "inputCharsSource"
  | "eventId"
  | "eventVersion"
  | "kind"
  | "task"
  | "effort"
  | "callOutcome"
  | "status"
  | "platformStatus"
  | "platformCode"
  | "durationMs"
  | "wallMs"
  | "requestBytes"
  | "responseBytes"
  | "promptBytes"
  | "cachedTokensIn"
  | "reasoningTokens"
  | "textTokens"
  | "textChars"
  | "rates"
  | "submissionChars"
  | "browserInputChars"
  | "fileBytes"
  | "fileKind"
  | "unitPages"
  | "facts"
  | "browserMs";

type ColumnName = FigureName | ExtraColumn;
type Row = Partial<Record<ColumnName, Cell>>;

// The columns in the order of the file. The type makes sure that each figure has a column.
const COLUMNS: Readonly<Record<ColumnName, Column>> = {
  table: { label: "Table" },
  environment: { label: "Environment" },
  item: { label: "Item" },
  value: { label: "Value" },
  siteId: { label: "Site id", mark: MEASURED },
  userId: { label: "User id", mark: MEASURED },
  jobId: { label: "Job id", mark: BROWSER },
  workflow: figure("workflow"),
  workflowSource: { label: "Source of the workflow" },
  model: figure("model"),
  usdEstimate: figure("usdEstimate"),
  modelCallsWithNoNeurons: figure("modelCallsWithNoNeurons"),
  conversionsWithNoNeurons: figure("conversionsWithNoNeurons"),
  neurons: figure("neurons"),
  tokensIn: figure("tokensIn"),
  tokensOut: figure("tokensOut"),
  modelCalls: figure("modelCalls"),
  conversions: figure("conversions"),
  jobs: figure("jobs"),
  jobsNotComplete: figure("jobsNotComplete"),
  median: { label: "Median USD", mark: COST_OF_ROW },
  p95: { label: "95th percentile USD", mark: COST_OF_ROW },
  costSource: { label: "Source of the cost figure" },
  jobsWithBrowserSize: figure("jobsWithBrowserSize"),
  jobsWithUnpricedCalls: figure("jobsWithUnpricedCalls"),
  jobsWithNoModelCall: figure("jobsWithNoModelCall"),
  startedAt: { label: "Start (UTC)", mark: MEASURED },
  endedAt: { label: "End (UTC)", mark: MEASURED },
  outcome: figure("outcome"),
  reason: { label: "Reason that the job is not complete", mark: BROWSER },
  callRows: figure("callRows"),
  browserEvents: figure("browserEvents"),
  inputKind: figure("inputKind"),
  inputBytes: figure("inputBytes"),
  inputPages: figure("inputPages"),
  inputFiles: figure("inputFiles"),
  inputChars: figure("inputChars"),
  inputCharsSource: { label: "Source of the input characters" },
  usdPerPage: figure("usdPerPage"),
  usdPer1000Chars: figure("usdPer1000Chars"),
  mappingUnits: figure("mappingUnits"),
  mappingCalls: figure("mappingCalls"),
  usdPerMappingUnit: figure("usdPerMappingUnit"),
  coreRecords: figure("coreRecords"),
  coreNotGet: figure("coreNotGet"),
  coreStatus400OrMore: figure("coreStatus400OrMore"),
  // A cell holds only the number, so the head gives the unit.
  coreResponseMs: figure("coreResponseMs", `${FIGURE_LABELS.coreResponseMs} in ms`),
  // The columns below are for the usage records only.
  eventId: { label: "Usage record id", mark: MEASURED },
  eventVersion: { label: "Version of the usage record", mark: MEASURED },
  kind: { label: "Kind", mark: MEASURED },
  task: { label: "Task", mark: MEASURED },
  effort: { label: "Effort", mark: MEASURED },
  // The outcome of a job comes from the browser, so the outcome of a call has its own column.
  callOutcome: { label: "Outcome of the call", mark: MEASURED },
  status: { label: "Status of the reply", mark: MEASURED },
  platformStatus: { label: "Status of the platform", mark: MEASURED },
  platformCode: { label: "Code of the platform", mark: MEASURED },
  durationMs: { label: "Platform call in ms", mark: MEASURED },
  wallMs: { label: "Whole call in ms", mark: MEASURED },
  requestBytes: { label: "Request bytes", mark: MEASURED },
  responseBytes: { label: "Response bytes", mark: MEASURED },
  promptBytes: { label: "Prompt bytes", mark: MEASURED },
  cachedTokensIn: { label: "Cached tokens in", mark: CLOUDFLARE },
  reasoningTokens: { label: "Reasoning tokens", mark: CLOUDFLARE },
  // The report does not add these to the tokens out, because no model made them.
  textTokens: { label: "Tokens of the converted text", mark: MEASURED },
  textChars: { label: "Characters of the converted text", mark: MEASURED },
  rates: { label: "Rate table of the call", mark: MEASURED },
  submissionChars: { label: "Submission characters", mark: MEASURED },
  browserInputChars: { label: "Input characters from the browser", mark: BROWSER },
  fileBytes: { label: "File bytes", mark: MEASURED },
  fileKind: { label: "File kind", mark: MEASURED },
  unitPages: { label: "Pages of the mapping unit", mark: MEASURED },
  facts: { label: "Facts of the mapping unit", mark: MEASURED },
  browserMs: { label: "Job time in ms", mark: BROWSER },
};

const COLUMN_NAMES = Object.keys(COLUMNS) as ColumnName[];

export type UsageCsvInput = { environment: EnvironmentName; ready: UsageReady; report: UsageReport };

export function usageCsvName(environment: EnvironmentName, { from, to, siteId }: UsageQuery): string {
  return `assist-usage-${environment}-${from}-to-${to}${siteId === undefined ? "" : `-site-${siteId}`}.csv`;
}

// The text of the file. It starts with the byte order mark, so that Excel reads it as UTF-8.
export function usageCsv({ environment, ready, report }: UsageCsvInput): string {
  const { models, ingestion } = report;
  const date = report.rates.priceDate;
  const rows: Row[] = [
    ...aboutRows(environment, ready, report),
    ...warningsOf(ready, report).map((value) => ({ table: "Warning", value })),
    ...models.rows.map((row) => ({ table: USAGE_TEXT.models, model: row.model, ...callCells(row) })),
    // The total has its own table name. A sum over the table of the models then does not count it.
    ...(models.rows.length === 0 ? [] : [{ table: "Total of the models", ...callCells(models.total) }]),
    ...report.siteWorkflows.map((row) => ({
      table: USAGE_TEXT.siteWorkflows,
      siteId: row.siteId,
      workflow: row.workflow,
      workflowSource: "measured for a call, reported by the browser for a job with no call",
      jobs: row.jobs,
      jobsNotComplete: row.jobsNotComplete,
      ...callCells(row),
    })),
    ...report.jobs.map((row) => ({ table: USAGE_TEXT.jobs, ...jobCells(row) })),
    ...report.jobsNotComplete.map((row) => ({
      table: USAGE_TEXT.notCompleteJobs,
      ...jobCells(row),
      reason: row.reason,
      callRows: row.callRows,
      browserEvents: known(row.browserEvents),
    })),
    ...(ingestion.jobs.length === 0 ? [] : distributionRows(ingestion)).map((row) => ({
      table: USAGE_TEXT.distributions,
      item: row.label,
      median: known(row.median),
      p95: known(row.p95),
      costSource: distributionMark(row, date),
      jobs: row.jobs,
      jobsWithBrowserSize: row.jobsWithBrowserSize,
      jobsWithUnpricedCalls: row.jobsWithUnpricedCalls,
    })),
    ...ingestion.jobs.map((row) => ({
      table: USAGE_TEXT.ingestionJobs,
      siteId: row.siteId,
      userId: row.userId,
      jobId: row.jobId,
      usdEstimate: known(row.usdEstimate),
      modelCallsWithNoNeurons: row.modelCallsWithNoNeurons,
      conversionsWithNoNeurons: row.conversionsWithNoNeurons,
      inputPages: known(row.pages),
      ...charsCells(row.chars),
      mappingUnits: row.mappingUnits,
      mappingCalls: row.mappingCalls,
      usdPerPage: known(row.usdPerPage),
      usdPer1000Chars: known(row.usdPer1000Chars),
      usdPerMappingUnit: known(row.usdPerMappingUnit),
    })),
    { table: "Other counts", conversions: models.conversions, jobsWithNoModelCall: ingestion.jobsWithNoModelCall },
    ...report.events.map((event) => ({ table: "Usage records", ...eventCells(event) })),
  ];
  const head = COLUMN_NAMES.map((name) => headText(COLUMNS[name], date));
  const lines = [head, ...rows.map((row) => COLUMN_NAMES.map((name) => (name === "environment" ? environment : row[name])))];
  return BOM + lines.map((cells) => cells.map(csvCell).join(",") + LINE_END).join("");
}

function headText({ label, mark }: Column, rateDate: string): string {
  return mark === undefined ? label : `${label} [${markWords(mark, rateDate)}]`;
}

// Excel reads a text that starts with one of these characters as a formula, also when the cell has quotes. An
// apostrophe before the text stops that. A model id starts with "@".
const FORMULA_START = /^[=+\-@\t\r\n]/;

export function csvCell(value: Cell): string {
  if (value === undefined) return "";
  // The text of a number is the shortest one that gives the same number again.
  if (typeof value === "number") return String(value);
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// A null figure is not known. It is never zero.
function known<Value>(value: Value | null | undefined): Value | string {
  return value ?? NOT_KNOWN;
}

function aboutRows(environment: EnvironmentName, ready: UsageReady, report: UsageReport): Row[] {
  const { query, core, jobIds } = ready;
  const { rates } = report;
  const items: [string, Cell][] = [
    ["Environment", environment],
    ["First day (UTC)", query.from],
    ["Last day (UTC)", query.to],
    ["Site filter", query.siteId ?? "every site"],
    ["Usage records that the page read", ready.events.length],
    ["Usage records in this file", report.events.length],
    ["USD", priceText(rates)],
    ["USD for each 1,000 neurons", rates.usdPer1000Neurons],
    ["Date of the rate table", rates.priceDate],
    ["Count of the Core calls", core.run.status === "idle" ? "The page did not count the Core calls." : countedText(core, jobIds.length)],
    ...(core.unmatched > 0 ? [["Rows of the Core search", coreUnmatchedText(core.unmatched)] satisfies [string, Cell]] : []),
    ["Sums", "Filter the column Table to one table before you add the figures of a column. The same cost is in more than one table. Do not add medians or percentiles."],
    ["Heads", "The head of a column gives the class and the source of its figure in brackets. A column with no class is not a cost or a load."],
    [NOT_KNOWN, "No record gave the figure. Do not read it as zero."],
    [USAGE_TEXT.notCounted, "The page did not read the Core records of the job. Do not read it as zero."],
    ["Empty cell", "The table does not have the figure, or the usage record does not have the field. Do not read it as zero."],
    ["Apostrophe", "An apostrophe is before a text that starts with a sign such as @. It is not a part of the text."],
    [USAGE_TEXT.models, USAGE_TEXT.modelsNote],
    [USAGE_TEXT.siteWorkflows, USAGE_TEXT.siteWorkflowsNote],
    [USAGE_TEXT.notCompleteJobs, USAGE_TEXT.notCompleteNote],
    [USAGE_TEXT.distributions, USAGE_TEXT.distributionsNote],
    [USAGE_TEXT.ingestionJobs, USAGE_TEXT.mappingUnits],
  ];
  return items.map(([item, value]) => ({ table: "About", item, value }));
}

// Each warning that the page shows, and the state of a Core count that did not end.
function warningsOf({ gaps, unmatched, core, jobIds }: UsageReady, report: UsageReport): string[] {
  const coreGap = coreGapText(core);
  return [
    ...(gaps.length > 0 ? [USAGE_TEXT.notWhole, ...gaps.map(gapText)] : []),
    ...(unmatched > 0 ? [unmatchedText(unmatched)] : []),
    ...(isOverNotCompleteLimit(report) ? [USAGE_TEXT.notComplete] : []),
    ...(report.rates.mixedRateDates ? [mixedRatesText(report.rates)] : []),
    ...(core.run.status === "reading" ? [`The count of the Core calls did not end before the export. ${countedText(core, jobIds.length)}`] : []),
    ...(core.run.status === "failed" ? [coreText(core, jobIds.length)] : []),
    ...(coreGap === undefined ? [] : [coreGap]),
  ];
}

function callCells(row: ModelFigures & Partial<CallFigures>): Row {
  return {
    usdEstimate: known(row.usdEstimate),
    modelCallsWithNoNeurons: row.modelCallsWithNoNeurons,
    conversionsWithNoNeurons: row.conversionsWithNoNeurons,
    neurons: known(row.neurons),
    tokensIn: known(row.tokensIn),
    tokensOut: known(row.tokensOut),
    modelCalls: row.modelCalls,
    conversions: row.conversions,
  };
}

function charsCells(chars: SourcedNumber | null): Row {
  return { inputChars: known(chars?.value), inputCharsSource: chars === null ? NOT_KNOWN : SOURCE_TEXT[chars.source] };
}

function jobCells(row: JobRow): Row {
  const { input, core } = row;
  return {
    siteId: row.siteId,
    userId: row.userId,
    jobId: row.jobId,
    workflow: row.workflow,
    workflowSource: SOURCE_TEXT[row.workflowSource],
    ...callCells(row),
    startedAt: row.startedAt,
    outcome: known(row.outcome),
    inputKind: known(input.kind),
    inputBytes: known(input.bytes),
    inputPages: known(input.pages),
    inputFiles: known(input.files),
    ...charsCells(input.chars),
    // Zero records is a different result from a job that the page did not count.
    coreRecords: core?.records ?? USAGE_TEXT.notCounted,
    coreNotGet: core?.notGet ?? USAGE_TEXT.notCounted,
    coreStatus400OrMore: core?.status400OrMore ?? USAGE_TEXT.notCounted,
    coreResponseMs: core?.responseMs ?? USAGE_TEXT.notCounted,
  };
}

// The fields of one event. The report counts tokens for a model call only, so the token count of a conversion has its
// own column. A field that the event does not have gives an empty cell. The neurons of a call, and the tokens of a model
// call, are then not known.
function eventCells(event: UsageEvent): Row {
  const source: FigureSource = event.kind === "job-summary" ? "browser" : "measured";
  const base: Row = {
    eventId: event.eventId,
    eventVersion: event.v,
    kind: event.kind,
    siteId: event.siteId,
    userId: event.userId,
    // The report writes a job id in lower case, so the two forms match.
    jobId: event.jobId?.toLowerCase(),
    workflow: event.workflow,
    workflowSource: SOURCE_TEXT[source],
    startedAt: event.startedAt,
    endedAt: event.endedAt,
    inputKind: event.browserInputKind,
    inputBytes: event.browserInputBytes,
    inputPages: event.browserInputPages,
    inputFiles: event.browserInputFiles,
    browserInputChars: event.browserInputChars,
  };
  if (event.kind === "job-summary") return { ...base, outcome: event.outcome, browserMs: event.browserMs, browserEvents: event.browserEvents };
  return {
    ...base,
    task: event.task,
    model: event.model,
    effort: event.effort,
    callOutcome: event.outcome,
    status: event.status,
    platformStatus: event.platformStatus,
    platformCode: event.platformCode,
    durationMs: event.durationMs,
    wallMs: event.wallMs,
    requestBytes: event.requestBytes,
    responseBytes: event.responseBytes,
    promptBytes: event.promptBytes,
    neurons: known(event.neurons),
    rates: event.rates,
    submissionChars: event.submissionChars,
    fileBytes: event.fileBytes,
    fileKind: event.fileKind,
    unitPages: event.unitPages,
    facts: event.facts,
    ...(event.kind === "conversion"
      ? { textTokens: event.completionTokens, textChars: event.textChars }
      : { tokensIn: known(event.promptTokens), tokensOut: known(event.completionTokens), cachedTokensIn: event.cachedPromptTokens, reasoningTokens: event.reasoningTokens }),
  };
}
