import type { ApiClient, ApiResult, CallOptions } from "./api";

// SchemeServe returns 429 when a burst of reads is over its rate limit. pacedReads gives a client whose GETs go
// through one queue: one GET at a time, with a pause after each answer. After an explicit 429, the queue waits and
// sends the same GET again, to the same base. A GET writes nothing, so a second send is safe.
// A write goes to the given client unchanged, outside the queue. It is never sent again: the step runner rule stays.
// The design and the values come from the experiment, ss-intent-assistant/public/client.js:88-100 (Retry-After) and
// :273-326 (queueRead), and docs/build-loop.md:471-474. That queue read 1,555 rules on dev with no 429.

// The first pause between two reads.
export const READ_PAUSE_MS = 1000;
// Each 429 doubles the pause, up to this value.
export const READ_PAUSE_MAX_MS = 10_000;
// The retries of one GET after a 429. The GET is sent READ_RETRIES + 1 times at most.
export const READ_RETRIES = 6;
// The wait before retry n (from 0) is at least READ_WAIT_FIRST_MS * 2^n, up to READ_WAIT_MAX_MS.
export const READ_WAIT_FIRST_MS = 5000;
export const READ_WAIT_MAX_MS = 60_000;
// A wait checks isCurrent at this interval, so a dropped run stops waiting within this time.
export const WAIT_CHECK_MS = 200;

// The caller no longer needs the reads. The queue sends nothing more for it.
export class ReadStoppedError extends Error {
  constructor() {
    super("The read is no longer needed.");
    this.name = "ReadStoppedError";
  }
}

export type PacedReadOptions = {
  // The first pause between two reads. Tests of the whole page set 0. A 429 still doubles it to READ_PAUSE_MS at least.
  pauseMs?: number;
};

// The options of one run of reads on a queue.
export type RunReadOptions = {
  // False when the caller no longer needs the reads, for example after a new run or the end of the session.
  isCurrent: () => boolean;
  // Called before each wait after a 429, with the wait in milliseconds and the number of the retry, from 1.
  onWait?: (ms: number, retry: number) => void;
};

export type ReadQueue = {
  // A client for one run. Its GETs go through the queue and check isCurrent. Its writes do not use the queue.
  reads: (options: RunReadOptions) => ApiClient;
};

// The wait that a Retry-After value asks for: whole seconds, or an HTTP date. Undefined for other text.
export function retryAfterMs(value: string | undefined, now: number): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  if (!/[A-Za-z]/.test(text)) return undefined;
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

function isRateLimited(result: ApiResult<unknown>): result is Extract<ApiResult<unknown>, { ok: false }> {
  return !result.ok && result.kind === "http" && result.status === 429;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One queue for a session API, as the experiment has one for each client. Make it once for each session, so that the
// pause and the wait after a 429 stay for the next run, and a new run waits for an open GET of an earlier run.
// A read that is no longer current rejects with ReadStoppedError.
export function pacedReads(api: ApiClient, { pauseMs = READ_PAUSE_MS }: PacedReadOptions = {}): ReadQueue {
  let pause = pauseMs;
  let nextReadAt = 0;
  let tail: Promise<unknown> = Promise.resolve();

  async function read<T>(path: string, options: CallOptions | undefined, { isCurrent, onWait }: RunReadOptions): Promise<ApiResult<T>> {
    const check = () => {
      if (!isCurrent()) throw new ReadStoppedError();
    };
    for (let retry = 0; ; retry += 1) {
      // Wait until nextReadAt. Check isCurrent before and during the wait.
      check();
      for (let left = nextReadAt - Date.now(); left > 0; left = nextReadAt - Date.now()) {
        await sleep(Math.min(left, WAIT_CHECK_MS));
        check();
      }
      let result: ApiResult<T>;
      try {
        result = await api.get<T>(path, options);
      } finally {
        nextReadAt = Date.now() + pause;
      }
      // The caller handles the end of the session, so the queue gives that result as it is.
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) return result;
      check();
      // Only an explicit 429 gets a retry. A network failure or a 5xx does not.
      if (!isRateLimited(result)) return result;
      pause = Math.min(READ_PAUSE_MAX_MS, Math.max(READ_PAUSE_MS, pause * 2));
      // Retry-After can only make the wait longer.
      const asked = retryAfterMs(result.retryAfter, Date.now()) ?? 0;
      const wait = Math.max(pause, Math.min(READ_WAIT_MAX_MS, READ_WAIT_FIRST_MS * 2 ** retry), asked);
      // The last 429 also sets the full wait, so the next read of the session waits too.
      nextReadAt = Date.now() + wait;
      if (retry >= READ_RETRIES) return result;
      onWait?.(wait, retry + 1);
    }
  }

  function reads(run: RunReadOptions): ApiClient {
    function get<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>> {
      const pending = tail.then(() => read<T>(path, options, run));
      tail = pending.catch(() => undefined);
      return pending;
    }
    return { ...api, get };
  }

  return { reads };
}
