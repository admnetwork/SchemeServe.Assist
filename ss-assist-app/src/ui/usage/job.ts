import type { FetchLike } from "../../client/auth";
import { formatJobContext, JOB_HEADER, type BrowserInput, type JobContext } from "../../domain/usage/job-context";

// The job of a workflow in the browser (slice 14, The job and the header). A workflow opens a job once, and sends each
// act and convert call of the job through withJob.

export function openJob(input: BrowserInput = {}): JobContext {
  return { ...input, jobId: crypto.randomUUID() };
}

// A send that adds the header of the job to each request. Use it for the act route and the convert route only.
// With no job, it is send itself.
export function withJob(send: FetchLike, job: JobContext | null | undefined): FetchLike {
  const value = job ? formatJobContext(job) : null;
  if (value === null) return send;
  return (url, init) => {
    const headers = new Headers(init.headers);
    headers.set(JOB_HEADER, value);
    return send(url, { ...init, headers });
  };
}
