import { CORRELATION_HEADER } from "../src/client/api";
import type { JobSummaryBody } from "../src/domain/usage/event";
import { JOB_HEADER, parseJobContext } from "../src/domain/usage/job-context";
import { USAGE_ROUTE } from "../src/jobs/usage/job";
import { header, type FetchCall } from "./fake-fetch";

// The usage jobs in the calls of a fake fetch (slice 14 Task 13).

export function summariesOf(api: { calls: FetchCall[] }): JobSummaryBody[] {
  return api.calls.filter((call) => call.url === USAGE_ROUTE).map((call) => JSON.parse(String(call.init.body)) as JobSummaryBody);
}

// The job id of an act, a convert, or a SchemeServe call. Undefined when the call names no job.
export function jobIdOf(call: FetchCall): string | undefined {
  return header(call.init, CORRELATION_HEADER) ?? parseJobContext(header(call.init, JOB_HEADER))?.jobId;
}

// The job id of each call, with no summary in the list.
export function jobIdsOf(calls: readonly FetchCall[]): (string | undefined)[] {
  return withoutSummaries(calls).map(jobIdOf);
}

// The calls with no summary of a job. The summary goes to the Worker, never to SchemeServe.
export function withoutSummaries(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter((call) => call.url !== USAGE_ROUTE);
}
