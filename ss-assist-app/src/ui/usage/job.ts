import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { USAGE_NUMBER_MAX, type JobOutcome, type JobSummaryBody, type Workflow } from "../../domain/usage/event";
import { formatJobContext, JOB_HEADER, parseJobContext, USAGE_EVENT_HEADER, type BrowserInput, type JobContext } from "../../domain/usage/job-context";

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

export const USAGE_ROUTE = "/apps/assist/api/usage";

// The open jobs of one workflow. Each job sends at most one summary (slice 14 Task 12). A workflow opens a job, sends its
// act and convert calls through send, and ends it. A job that ended, or that is not of this workflow, changes nothing.
export type Jobs = {
  open(input?: BrowserInput): JobContext;
  // Keep the latest input of an open job. leave sends it.
  update(job: JobContext): void;
  // The send of withJob. It also counts the calls of the job, and the replies that name a usage event.
  send(job: JobContext | null | undefined): FetchLike;
  // End the job and send its summary. The input of the summary is that of job.
  end(job: JobContext | null | undefined, outcome: JobOutcome): void;
  // End the job. It sends a summary only when the job made an act or a convert call.
  endIfCalled(job: JobContext, outcome: JobOutcome): void;
  // The page closes: end each open job as abandoned.
  leave(): void;
  // Drop each open job with no summary.
  forget(): void;
};

type OpenJob = { job: JobContext; startedAt: number; calls: number; events: number };

// The summary goes out with the ss_access cookie. So send none when the session ended, or when the cookie is now of
// another user or site. checkCookie ends the session then, as the timer of App does.
function sameIdentity(session: Pick<Session, "identity" | "current" | "checkCookie">): boolean {
  return session.checkCookie?.() !== "ended" && session.current() === session.identity;
}

export function createJobs(
  workflow: Workflow,
  session: Pick<Session, "identity" | "current" | "checkCookie">,
  fetch: FetchLike,
  clock: () => number = () => performance.now(),
): Jobs {
  const openJobs = new Map<string, OpenJob>();

  // Best effort: a failure shows nothing, and nothing sends the summary again. keepalive lets the request end after the
  // page closes.
  async function post(body: JobSummaryBody): Promise<void> {
    try {
      await fetch(USAGE_ROUTE, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      // The usage page shows a job with no summary as not complete.
    }
  }

  const jobs: Jobs = {
    open(input) {
      const job = openJob(input);
      openJobs.set(job.jobId, { job, startedAt: clock(), calls: 0, events: 0 });
      return job;
    },
    update(job) {
      const open = openJobs.get(job.jobId);
      if (open !== undefined) open.job = job;
    },
    send(job) {
      const send = withJob(fetch, job);
      const open = job ? openJobs.get(job.jobId) : undefined;
      if (open === undefined) return send;
      return async (url, init) => {
        open.calls += 1;
        const response = await send(url, init);
        if (response.headers.has(USAGE_EVENT_HEADER)) open.events += 1;
        return response;
      };
    },
    end(job, outcome) {
      const open = job ? openJobs.get(job.jobId) : undefined;
      if (!job || open === undefined) return;
      openJobs.delete(job.jobId);
      // The grammar of the header leaves out an input that the Worker refuses.
      const input = parseJobContext(formatJobContext(job));
      if (input === null || !sameIdentity(session)) return;
      const browserMs = Math.min(USAGE_NUMBER_MAX, Math.max(0, Math.round(clock() - open.startedAt)));
      void post({ ...input, workflow, outcome, browserMs, browserEvents: open.events });
    },
    endIfCalled(job, outcome) {
      if (openJobs.get(job.jobId)?.calls === 0) openJobs.delete(job.jobId);
      else jobs.end(job, outcome);
    },
    leave() {
      for (const { job } of [...openJobs.values()]) jobs.end(job, "abandoned");
    },
    forget: () => openJobs.clear(),
  };
  return jobs;
}
