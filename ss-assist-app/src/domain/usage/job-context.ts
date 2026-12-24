import { BROWSER_INPUT_KINDS, isGuid, isUsageNumber, type BrowserInputKind, type ModelCallEvent } from "./event";

// The job of a request, and the grammar of the header X-Assist-Job that carries it
// (docs/specs/doing/slice-14-usage-cost-logging.md, The job and the header):
//   job=<guid>;kind=<kind>;bytes=<n>;pages=<n>;chars=<n>;files=<n>
// Only job is required. The keys come in this order, each at most one time, with no spaces. A number is a whole number
// from 0 to USAGE_NUMBER_MAX with no sign and no leading zero. The header holds an id, a name from a closed list, and
// sizes only. It never holds a file name or text of a submission.

export const JOB_HEADER = "X-Assist-Job";

// The reply header that names the last usage event of an act, a convert, or a chat request.
export const USAGE_EVENT_HEADER = "X-Assist-Usage-Event";

// What the browser reports of the input. The keys are those of the usage event.
export type BrowserInput = Pick<ModelCallEvent, "browserInputKind" | "browserInputBytes" | "browserInputPages" | "browserInputChars" | "browserInputFiles">;

export type JobContext = BrowserInput & { jobId: string };

const NUMBER_FIELDS = [
  ["bytes", "browserInputBytes"],
  ["pages", "browserInputPages"],
  ["chars", "browserInputChars"],
  ["files", "browserInputFiles"],
] as const;

const GRAMMAR = new RegExp(`^job=([^;]+)(?:;kind=(${BROWSER_INPUT_KINDS.join("|")}))?${NUMBER_FIELDS.map(([key]) => `(?:;${key}=(0|[1-9]\\d{0,9}))?`).join("")}$`);

// The job of a header value, or null when there is no header or it does not match the grammar. It never throws.
export function parseJobContext(header: string | null | undefined): JobContext | null {
  const match = GRAMMAR.exec(header ?? "");
  if (match === null) return null;
  const [, jobId, kind, ...numbers] = match;
  if (jobId === undefined || !isGuid(jobId)) return null;
  const job: JobContext = { jobId };
  // The grammar matches a kind of the closed list only.
  if (kind !== undefined) job.browserInputKind = kind as BrowserInputKind;
  for (const [index, [, field]] of NUMBER_FIELDS.entries()) {
    const text = numbers[index];
    if (text === undefined) continue;
    const value = Number(text);
    if (!isUsageNumber(value)) return null;
    job[field] = value;
  }
  return job;
}

// The header value of a job. It leaves out a kind or a number that the parser refuses. Null when the job id is not a
// GUID, and the caller then sends no header.
export function formatJobContext(job: JobContext): string | null {
  if (!isGuid(job.jobId)) return null;
  const parts = [`job=${job.jobId}`];
  const kind = job.browserInputKind;
  if (kind !== undefined && BROWSER_INPUT_KINDS.includes(kind)) parts.push(`kind=${kind}`);
  for (const [key, field] of NUMBER_FIELDS) {
    const value = job[field];
    if (isUsageNumber(value)) parts.push(`${key}=${value}`);
  }
  return parts.join(";");
}
