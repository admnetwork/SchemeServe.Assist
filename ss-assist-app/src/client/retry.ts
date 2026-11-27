import type { ApiClient, ApiResult, CallOptions } from "./api";

// SchemeServe returns 429 when a burst of reads is over its rate limit. A GET writes nothing, so a second send is safe.
// retryReads gives a client whose GET waits after a 429 and sends the same GET again, to the same base.
// A write goes to the given client unchanged. It is never sent again: the step runner rule stays.

// The sends of one GET, the first send included.
export const READ_TRIES = 8;
// The first wait without a Retry-After header. Each later wait is twice as long, up to READ_WAIT_MAX_MS.
export const READ_WAIT_FIRST_MS = 1000;
export const READ_WAIT_MAX_MS = 30_000;
// The longest wait that a Retry-After header can set.
export const RETRY_AFTER_MAX_MS = 120_000;
// A wait checks isCurrent at this interval, so a dropped run stops waiting within this time.
export const WAIT_CHECK_MS = 200;

export type ReadRetryOptions = {
  // False when the caller no longer needs the reads, for example after a new run or the end of the session.
  isCurrent: () => boolean;
  // Called before each wait, with the wait in milliseconds.
  onWait?: (ms: number) => void;
};

export type ReadRetry = {
  api: ApiClient;
  // True after any GET of this client got 429.
  limited: () => boolean;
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

// The wait before the next send, after `waits` earlier waits.
function waitMs(result: Extract<ApiResult<unknown>, { ok: false }>, waits: number): number {
  const asked = retryAfterMs(result.retryAfter, Date.now());
  if (asked !== undefined) return Math.min(asked, RETRY_AFTER_MAX_MS);
  return Math.min(READ_WAIT_FIRST_MS * 2 ** waits, READ_WAIT_MAX_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// True when the whole wait passed and the caller still needs the read.
async function wait(ms: number, isCurrent: () => boolean): Promise<boolean> {
  let left = ms;
  while (left > 0) {
    if (!isCurrent()) return false;
    const step = Math.min(left, WAIT_CHECK_MS);
    await sleep(step);
    left -= step;
  }
  return isCurrent();
}

export function retryReads(api: ApiClient, { isCurrent, onWait }: ReadRetryOptions): ReadRetry {
  let limited = false;

  async function get<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>> {
    let result = await api.get<T>(path, options);
    for (let tries = 1; isRateLimited(result); tries += 1) {
      limited = true;
      // After the last try, or when the caller no longer needs the read, give the 429.
      if (tries >= READ_TRIES) return result;
      const ms = waitMs(result, tries - 1);
      onWait?.(ms);
      if (!(await wait(ms, isCurrent))) return result;
      result = await api.get<T>(path, options);
    }
    return result;
  }

  return { api: { ...api, get }, limited: () => limited };
}
