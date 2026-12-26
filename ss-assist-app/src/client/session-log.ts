import { createSessionLog, errorCodeOf, type ErrorCode, type LogInput, type RequestStage, type SessionLogView } from "../domain/session-log/log";
import type { FetchLike } from "./auth";
import type { Session } from "./session";

// The log of a session (slice 13 Task 21). It lives in page memory only. No code writes it to storage or sends it.
// It belongs to the session object, so it ends with a sign-out, a 401 that ends the session, and a reload.
//
// createApiClient (api.ts) adds a line for each SchemeServe request. loggedFetch adds the lines of each other request
// of a session. Two requests go past the log, because no session exists at that time: POST /auth/token of the sign-in
// (auth.ts) and GET /apps/assist/api/session of the page start (App.tsx).
// A failure of the log changes nothing for the caller: each function here catches its own errors.
const logs = new WeakMap<Session, ReturnType<typeof createSessionLog>>();

// The chat reads the log, and the write check of the chat tools (test/write-reach.ts) refuses each member with the name delete. So a new
// log takes the place of the old one here.
export function sessionLog(session: Session): SessionLogView {
  if (session.current() === undefined) logs.set(session, createSessionLog());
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

// Watch the read of the body by the caller, for a reply of the Assist Worker. The caller gets the same value or error.
// The Worker names its error in {error}. A 200 can also fail here: its body breaks, or it is not JSON.
// The log makes no copy of the body, because a copy holds the connection. So a body that nobody reads adds nothing.
function watchBody(response: Response, onProblem: (code: ErrorCode) => void): void {
  const { ok } = response;
  const see = (body: unknown) => {
    if (!ok) onProblem(errorCodeOf((body as { error?: unknown } | null)?.error));
  };
  const { json, text } = response;
  response.json = async () => {
    let body: unknown;
    try {
      body = await json.call(response);
    } catch (error) {
      if (!(error instanceof SyntaxError)) onProblem(thrownCode(error));
      else if (ok) onProblem("bad-reply");
      throw error;
    }
    see(body);
    return body;
  };
  response.text = async () => {
    let body: string;
    try {
      body = await text.call(response);
    } catch (error) {
      onProblem(thrownCode(error));
      throw error;
    }
    try {
      see(JSON.parse(body));
    } catch {
      if (ok) onProblem("bad-reply");
    }
    return body;
  };
}

let lastCall = 0;

// A send that logs each request: the calls of the Assist Worker, the refresh of the token, and a template file.
// The line with the status comes at once. A problem of the body adds a second line with the same call number.
// The SchemeServe client has its own line, so do not give it this send.
export function loggedFetch(session: Session, send: FetchLike, of: { stage?: RequestStage; correlationId?: string } = {}): FetchLike {
  return async (url, init) => {
    const log = startLine(session);
    const isAssist = url.startsWith("/");
    const call = isAssist ? (lastCall += 1) : undefined;
    const request = (end: Pick<LogInput, "status" | "code">) => log(() => ({ kind: "request", method: init.method ?? "GET", url, stage: of.stage ?? "sent", correlationId: of.correlationId, call, ...end }));
    let response: Response;
    try {
      response = await send(url, init);
    } catch (error) {
      request({ code: thrownCode(error) });
      throw error;
    }
    const { ok, status } = response;
    request(ok ? { status } : { status, code: "http" });
    try {
      if (isAssist) watchBody(response, (code) => request({ status, code }));
    } catch {
      // The log has the status only.
    }
    return response;
  };
}
