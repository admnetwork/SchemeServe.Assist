// The time limit of a model call (plan Task 10 of slice 2a). Workers AI stops a call after about 235 s with an
// "unavailable" error (docs/model-results.md). The Worker maps that error to the code "unavailable", the same code as a
// model service that does not answer. The browser tells the two apart by the time of the act request: an
// "unavailable" stop after TIME_LIMIT_MS or more is a stop at the time limit.
//
// The browser measures the time, from the start of the act request to its response. That time holds the model call, so
// it is never shorter than the call. The 35 s between TIME_LIMIT_MS and the platform limit is much more than the time
// of the network and of the Worker work around the call. A Worker tag would need a new error code in each act route
// and each caller, and it would give the same answer. Assist sets no time limit, token cap, or effort cap of its own.

export const TIME_LIMIT_MS = 200_000;

export const TIME_LIMIT_TEXT =
  "The model service stopped the request at its time limit. The request took too long. A narrower request can help, for example a change to one page.";

// True when a Worker error code and the time of the request show a stop at the time limit.
export function isTimeLimit(code: string | undefined, elapsedMs: number): boolean {
  return code === "unavailable" && elapsedMs >= TIME_LIMIT_MS;
}
