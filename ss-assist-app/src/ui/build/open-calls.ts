import type { FetchLike } from "../../client/auth";

// The model calls in progress of a specification build, and the stop of one of them (slice 11 Task 35).
//
// A model can write with no end. Then each sign of the call is good, and nothing stops it. There is no limit for the total time,
// because a long call can still end well. So the view shows how long the longest call has run, and the person decides. again() stops that one
// call and makes it again with the same body. The caller waits for the reply of the new call, so no other call and no result changes.

// The view shows the longest call after this time. Most calls end before it.
export const LONG_CALL_MS = 2 * 60_000;

// title is the title of the section that the call is about, when it has one.
export type OpenCall = { startedAt: number; title?: string; again(): void };

export type OpenCalls = {
  get(): readonly OpenCall[];
  subscribe(listener: () => void): () => void;
  // A send that keeps each call in the list while it is in progress.
  follow(send: FetchLike): FetchLike;
};

function titleOf(body: unknown): string | undefined {
  try {
    const { section } = JSON.parse(String(body)) as { section?: { title?: unknown } };
    return typeof section?.title === "string" ? section.title : undefined;
  } catch {
    return undefined;
  }
}

export function createOpenCalls(): OpenCalls {
  let calls: readonly OpenCall[] = [];
  const listeners = new Set<() => void>();
  const set = (next: readonly OpenCall[]) => {
    calls = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => calls,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    follow: (send) => async (url, init) => {
      const run = init.signal;
      const title = titleOf(init.body);
      for (;;) {
        const own = new AbortController();
        const stop = () => own.abort();
        let isAgain = false;
        const call: OpenCall = {
          startedAt: Date.now(),
          ...(title === undefined ? {} : { title }),
          again() {
            isAgain = true;
            stop();
          },
        };
        if (run?.aborted) stop();
        // The listener stays after the call, because the caller can still read the body.
        run?.addEventListener("abort", stop, { once: true });
        set([...calls, call]);
        try {
          const response = await send(url, { ...init, signal: own.signal });
          if (!isAgain || run?.aborted) return response;
        } catch (error) {
          if (!isAgain || run?.aborted) throw error;
        } finally {
          set(calls.filter((one) => one !== call));
        }
      }
    },
  };
}
