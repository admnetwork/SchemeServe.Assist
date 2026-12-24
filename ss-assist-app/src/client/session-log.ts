import { createSessionLog, errorCodeOf, type ErrorCode, type LogInput, type RequestStage, type SessionLogView } from "../domain/session-log/log";
import type { FetchLike } from "./auth";
import type { Session } from "./session";

// The log of a session (slice 13 Task 21). It lives in page memory only. No code writes it to storage or sends it.
// It belongs to the session object, so it ends with a sign-out, a 401 that ends the session, and a reload.
//
// createApiClient (api.ts) adds a line for each SchemeServe request. loggedFetch adds a line for each other request.
// A failure of the log changes nothing for the caller: each function here catches its own errors.
const logs = new WeakMap<Session, ReturnType<typeof createSessionLog>>();

export function sessionLog(session: Session): SessionLogView {
  if (session.current() === undefined) logs.delete(session);
  return logs.get(session)?.read() ?? { lines: [], dropped: 0 };
}

// Start the time of a line. Call the result at the end. It makes the line only then, so an error in it stays here.
// After the end of the session it adds nothing.
export function startLine(session: Session): (line: () => LogInput) => void {
  let from: number | undefined;
  try {
    from = performance.now();
  } catch {
    // The line has no time.
  }
  return (line) => {
    try {
      if (session.current() === undefined) return void logs.delete(session);
      const log = logs.get(session) ?? createSessionLog();
      logs.set(session, log);
      log.add({ ...(from === undefined ? {} : { ms: performance.now() - from }), ...line() });
    } catch {
      // The work of the person goes on with no line.
    }
  };
}

// The code of a fetch that threw. The text of the error does not go in the log.
function thrownCode(error: unknown): ErrorCode {
  const name = error instanceof DOMException ? error.name : "";
  return name === "AbortError" ? "stopped" : name === "TimeoutError" ? "timeout" : "network";
}

// The Assist Worker names its error in {error}. The reply stays unread for the caller. No other host gets this read.
async function replyCode(response: Response, url: string): Promise<ErrorCode> {
  if (!url.startsWith("/")) return "http";
  try {
    return errorCodeOf(((await response.clone().json()) as { error?: unknown } | null)?.error);
  } catch {
    return "http";
  }
}

// A send with a line for each request: the calls of the Assist Worker, the refresh of the token, and a template file.
// The SchemeServe client has its own line, so do not give it this send.
export function loggedFetch(session: Session, send: FetchLike, of: { stage?: RequestStage; correlationId?: string } = {}): FetchLike {
  return async (url, init) => {
    const log = startLine(session);
    const request = (end: Pick<LogInput, "status" | "code">) => log(() => ({ kind: "request", method: init.method ?? "GET", url, stage: of.stage ?? "sent", correlationId: of.correlationId, ...end }));
    let response: Response;
    try {
      response = await send(url, init);
    } catch (error) {
      request({ code: thrownCode(error) });
      throw error;
    }
    const { ok, status } = response;
    if (ok) request({ status });
    // The caller does not wait for this read.
    else void replyCode(response, url).then((code) => request({ status, code }));
    return response;
  };
}
