import type { LogGap } from "../../client/logs";
import type { Distribution, FigureName, UsageReport } from "../../domain/usage/report";
import { plural } from "../text";
import { FIGURE_LABELS, markText, NOT_KNOWN, SOURCE_TEXT } from "./usage-figures";
import { MAX_PERIOD_DAYS } from "./usage-period";
import type { CoreCount, UsageReady } from "./useUsageReport";

// The text and the warnings of the usage report. The page and the CSV (usage-csv.ts) read them from here, so that both
// say the same.

export const NEEDS_SUPER_USER = "The usage page needs an AdmSuperUser. SchemeServe gives its log records only to an AdmSuperUser.";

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
    "\"About this table\" gives the class and the source of each figure. The site, the user, and the times are measured. The browser makes each job id.",
  noNeurons: "A call with no neurons has no known cost, so the cost leaves it out. A conversion never has neurons.",
  // The first part of a stream gives the input tokens, and the last part gives the cached tokens (ChatStreamReader.usage).
  notWholeCalls:
    "A model call that stopped before its end has the tokens that came before the stop. It can also end with no total. In both cases its cached tokens are not known, so its cost uses the full price for each input token and can be too high.",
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
  export: "Export CSV",
  exportNote: "The file has the usage records of the period, the figures of each table, and the Core figures of each job that the page counted.",
} as const;

// The limit of the spec (Limits, item 2): at most 1 job in 100 is not complete.
const NOT_COMPLETE_LIMIT = 0.01;

export function isWhole({ gaps, unmatched }: UsageReady): boolean {
  return gaps.length === 0 && unmatched === 0;
}

const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

export function gapText({ from, hours, reason, received, total }: LogGap): string {
  if (reason === "not-read") return `${from}${hours ? `, ${hourText(hours.from)} to ${hourText(hours.to)} UTC` : ""}: SchemeServe could not complete the search, so the figures do not have these records.`;
  if (reason === "empty-page") return `${from}: Arden gave ${received} of ${total} rows.`;
  if (reason === "repeated-row") return `${from}: Arden gave a row twice, so another row can be absent.`;
  return `${from}: the number of rows changed during the read. Do the search again.`;
}

export function unmatchedText(unmatched: number): string {
  return `${plural(unmatched, "usage row does", "usage rows do")} not have the form that Assist expects. The page cannot read such a row, so it is not in the figures. The true cost can be higher.`;
}

export function isOverNotCompleteLimit({ jobs, jobsNotComplete }: UsageReport): boolean {
  const all = jobs.length + jobsNotComplete.length;
  return all > 0 && jobsNotComplete.length / all > NOT_COMPLETE_LIMIT;
}

export function mixedRatesText({ eventRateDates }: UsageReport["rates"]): string {
  return `The calls of this period used more than one rate table: ${eventRateDates.join(", ")}. Two calls with the same tokens can have different costs.`;
}

export function priceText({ usdPer1000Neurons, priceDate }: UsageReport["rates"]): string {
  return `USD is an estimate. It is the neurons at $${usdPer1000Neurons} for each 1,000 neurons, from the rate table of ${priceDate}. ${USAGE_TEXT.noNeurons} ${USAGE_TEXT.notWholeCalls}`;
}

export function countedText({ countedJobIds }: CoreCount, jobs: number): string {
  return `The page has the Core calls of ${countedJobIds.length} of ${plural(jobs, "job", "jobs")}.`;
}

export function coreText(core: CoreCount, jobs: number): string {
  const { run } = core;
  const counted = countedText(core, jobs);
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

// The warning for the groups of jobs whose Core read is not complete, or undefined when there is no such group.
export function coreGapText({ gaps }: CoreCount): string | undefined {
  const jobs = new Set(gaps.flatMap((gap) => gap.jobIds ?? [])).size;
  if (jobs === 0) return undefined;
  return `The count of ${plural(jobs, "job", "jobs")} is not whole, because Arden did not give each row. The page shows such a job as not counted.`;
}

export function coreUnmatchedText(unmatched: number): string {
  return `${plural(unmatched, "row", "rows")} of the Core search did not have the form of an API call, so the page does not count ${unmatched === 1 ? "it" : "them"}. The status row of a background task has no method, so such a row is usual.`;
}

export type DistributionRow = Distribution & { figure: FigureName; label: string };

export function distributionRows(ingestion: UsageReport["ingestion"]): DistributionRow[] {
  return [
    { figure: "usdEstimate", label: "USD for each job", ...ingestion.usdPerJob },
    { figure: "usdPerPage", label: FIGURE_LABELS.usdPerPage, ...ingestion.usdPerPage },
    { figure: "usdPer1000Chars", label: FIGURE_LABELS.usdPer1000Chars, ...ingestion.usdPer1000Chars },
    { figure: "usdPerMappingUnit", label: FIGURE_LABELS.usdPerMappingUnit, ...ingestion.usdPerMappingUnit },
  ];
}

// The class, the source, and the value of the cost figure of a row.
export function distributionMark(row: DistributionRow, date: string): string {
  return row.figure === "usdPer1000Chars" ? charsMark(row, date) : markText(row.figure, date);
}

// The character counts of the jobs can have two sources. The row then names both.
function charsMark({ jobs, jobsWithBrowserSize }: DistributionRow, date: string): string {
  const sources = [...(jobsWithBrowserSize < jobs ? [SOURCE_TEXT.measured] : []), ...(jobsWithBrowserSize > 0 ? [SOURCE_TEXT.browser] : [])];
  return markText("usdPer1000Chars", date).replace("source in each row", sources.length > 0 ? sources.join(" and ") : NOT_KNOWN);
}
