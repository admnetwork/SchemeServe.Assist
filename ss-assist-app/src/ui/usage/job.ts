import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { loggedFetch } from "../../client/session-log";
import { ACT_ACCEPT, ACT_ROUTE, ActNoAnswer, fetchAct } from "../../domain/act-stream";
import type { StepResult } from "../../domain/proposal";
import { createModelProgress, type ModelProgress } from "../parts/model-progress";
import { USAGE_NUMBER_MAX, type JobOutcome, type JobSummaryBody, type Workflow } from "../../domain/usage/event";
import { formatJobContext, JOB_HEADER, parseJobContext, USAGE_EVENT_HEADER, type BrowserInput, type JobContext } from "../../domain/usage/job-context";

// The job of a workflow in the browser (slice 14, The job and the header). A workflow opens a job once, and sends each
// act, convert, and chat call of the job through withJob.

// A browser can refuse to give an id, for example on a page with no HTTPS. The job then has an id that is not a GUID, so
// its calls have no header and it sends no summary. The work of the person goes on.
export function openJob(input: BrowserInput = {}): JobContext {
  let jobId = "";
  try {
    jobId = crypto.randomUUID();
  } catch {
    // The usage page does not show this job.
  }
  return { ...input, jobId };
}

// A send that adds the header of the job to each request. Use it for the act, convert, and chat routes only.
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

export const NO_ANSWER_TEXT = "The server of Assist gave no answer, so Assist stopped the call. Check the network connection.";

// A send that asks for the streamed form of each act call, and gives the reply that the Worker put in its envelope. So each
// caller, the session log, and the count of events see the status and the body of the act route. progress follows the call.
// A dead connection gives the reply of a model with no sign, so a build makes the call one more time (../build/again-if-silent.ts).
function withActStream(send: FetchLike, progress: ModelProgress): FetchLike {
  return async (url, init) => {
    if (url !== ACT_ROUTE) return send(url, init);
    const headers = new Headers(init.headers);
    headers.set("accept", ACT_ACCEPT);
    const call = progress.begin();
    try {
      return await fetchAct(send, url, { ...init, headers }, call.sign);
    } catch (error) {
      if (!(error instanceof ActNoAnswer)) throw error;
      return new Response(JSON.stringify({ error: "unavailable", message: NO_ANSWER_TEXT, silent: true }), { status: 502, headers: { "content-type": "application/json" } });
    } finally {
      call.end();
    }
  };
}

export const USAGE_ROUTE = "/apps/assist/api/usage";
// The upload of a file (documents.ts).
const UPLOAD_PATH = "/fileuploads/upload";

// The open jobs of one workflow. Each job sends at most one summary (slice 14 Task 12). A workflow opens a job, sends its
// act, convert, and chat calls through send, and ends it. A job that ended, or that is not of this workflow, changes nothing.
export type Jobs = {
  // What the model does in the open act calls of the workflow. A working line takes it.
  progress: ModelProgress;
  open(input?: BrowserInput): JobContext;
  // Replace the input of an open job. The summary always takes the input of the last open or update, on each way to end.
  update(job: JobContext): void;
  // The send of withJob. It also counts the calls of the job, and the replies that name a usage event.
  send(job: JobContext | null | undefined): FetchLike;
  // A SchemeServe client for the calls of the job. It keeps the id of the job, also after the job ends. With no job, its
  // calls have no id. onWrite runs after each call that is not a GET and that SchemeServe took. A
  // file upload does not count, because the file changes nothing until a later write uses it.
  clientOf(job: JobContext | null | undefined, onWrite?: () => void): ApiClient;
  // SchemeServe made the change that the person confirmed, or the file was made. Each way to end the job then gives
  // "confirmed", also a failure or a closed page after it.
  made(job: JobContext | null | undefined): void;
  // End the job and send its summary.
  end(job: JobContext | null | undefined, outcome: JobOutcome): void;
  // End the job. It sends a summary only when the job made an act, a convert, or a SchemeServe call.
  endIfCalled(job: JobContext, outcome: JobOutcome): void;
  // The page closes: end each open job as abandoned.
  leave(): void;
};

type OpenJob = { job: JobContext; startedAt: number; calls: number; events: number; made: boolean };

// True when SchemeServe made at least one of the changes. A step with a check has a read-back, so its write landed, also
// when the read-back differs.
export function changeMade(steps: readonly StepResult[]): boolean {
  return steps.some(({ state, check }) => state === "done" || state === "held" || check !== undefined);
}

// The summary goes out with the ss_access cookie. So send none when the session ended, or when the cookie is now of
// another user or site. checkCookie ends the session then, as the timer of App does.
function sameIdentity(session: Pick<Session, "identity" | "current" | "checkCookie">): boolean {
  return session.checkCookie?.() !== "ended" && session.current() === session.identity;
}

export function createJobs(
  workflow: Workflow,
  session: Session,
  fetch: FetchLike,
  clock: () => number = () => performance.now(),
): Jobs {
  const openJobs = new Map<string, OpenJob>();
  const progress = createModelProgress();

  // Best effort: a failure shows nothing, and nothing sends the summary again. keepalive lets the request end after the
  // page closes.
  async function post(body: JobSummaryBody): Promise<void> {
    try {
      await loggedFetch(session, fetch, { stage: workflow, correlationId: body.jobId })(USAGE_ROUTE, {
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
    progress,
    open(input) {
      const job = openJob(input);
      openJobs.set(job.jobId, { job, startedAt: clock(), calls: 0, events: 0, made: false });
      return job;
    },
    update(job) {
      const open = openJobs.get(job.jobId);
      if (open !== undefined) open.job = job;
    },
    send(job) {
      // Each act, convert, chat, and transcribe call goes through here, so this is the one place for its log line.
      const send = loggedFetch(session, withJob(withActStream(fetch, progress), job), { stage: workflow, correlationId: job?.jobId });
      const open = job ? openJobs.get(job.jobId) : undefined;
      if (open === undefined) return send;
      return async (url, init) => {
        open.calls += 1;
        const response = await send(url, init);
        if (response.headers.has(USAGE_EVENT_HEADER)) open.events += 1;
        return response;
      };
    },
    clientOf(job, onWrite) {
      if (!job) return createApiClient(session, { fetch });
      const { jobId } = job;
      const send: FetchLike = async (url, init) => {
        const open = openJobs.get(jobId);
        if (open !== undefined) open.calls += 1;
        const response = await fetch(url, init);
        if (response.ok && init.method !== "GET" && !url.endsWith(UPLOAD_PATH)) onWrite?.();
        return response;
      };
      return createApiClient(session, { fetch: send, jobId });
    },
    made(job) {
      const open = job ? openJobs.get(job.jobId) : undefined;
      if (open !== undefined) open.made = true;
    },
    end(job, outcome) {
      const open = job ? openJobs.get(job.jobId) : undefined;
      if (!job || open === undefined) return;
      openJobs.delete(job.jobId);
      // The grammar of the header leaves out an input that the Worker refuses.
      const input = parseJobContext(formatJobContext(open.job));
      if (input === null || !sameIdentity(session)) return;
      const browserMs = Math.min(USAGE_NUMBER_MAX, Math.max(0, Math.round(clock() - open.startedAt)));
      void post({ ...input, workflow, outcome: open.made ? "confirmed" : outcome, browserMs, browserEvents: open.events });
    },
    endIfCalled(job, outcome) {
      if (openJobs.get(job.jobId)?.calls === 0) openJobs.delete(job.jobId);
      else jobs.end(job, outcome);
    },
    leave() {
      for (const { job } of [...openJobs.values()]) jobs.end(job, "abandoned");
    },
  };
  return jobs;
}
