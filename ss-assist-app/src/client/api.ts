import { isGuid } from "../domain/usage/event";
import { canSend } from "./allowlist";
import type { FetchLike } from "./auth";
import { isKnownBase } from "./environments";
import type { Session, SessionIdentity } from "./session";
import { startLine } from "./session-log";
import { tokenOf } from "./token-access";
import { countWrite } from "./write-count";

export type ApiFailureKind =
  | "signed-out"
  | "unknown-base"
  | "bad-path"
  | "auth-route"
  | "read-only"
  | "no-token"
  | "network"
  | "unauthorized"
  // A call other than GET got 401, and the refresh passed, or cookie mode read a new token from the cookie. The client
  // did not send it again, because the write may have landed.
  | "unauthorized-after-send"
  // A call other than GET did not end within WRITE_TIMEOUT_MS. The write may have landed.
  | "timeout"
  | "session-ended"
  | "http"
  | "bad-json";

// The client refuses these before it sends the call, so SchemeServe did not get it. The client never sends a write
// twice, so "no-token" can only come before the first send. "unauthorized-after-send" is not here: Core can answer
// 401 after the write landed.
export const NOT_SENT_FAILURES: ReadonlySet<ApiFailureKind> = new Set<ApiFailureKind>([
  "signed-out",
  "unknown-base",
  "bad-path",
  "auth-route",
  "read-only",
  "no-token",
]);

// retryAfter is the raw Retry-After header of a 429, when the response has one and the browser exposes it.
// A cross-origin response exposes it only when Access-Control-Expose-Headers names it. retry.ts reads it.
export type ApiResult<T = unknown> =
  | { ok: true; status: number; data: T }
  | { ok: false; kind: ApiFailureKind; status?: number; retryAfter?: string };

// A 400 to a call that set errorBody. The body is the response text, or undefined when it could not be read.
// Only such a call gets this result, so no other call gets platform text.
export type BadRequestFailure = { ok: false; kind: "bad-request"; status: 400; body: string | undefined };

export type ErrorBodyResult<T = unknown> = ApiResult<T> | BadRequestFailure;

// A 4xx other than 401, or a 5xx, to a call that set errorText. The body is the response text, or undefined when it
// could not be read. Only such a call gets it. The caller reads only the message from it (core-message.ts).
export type HttpTextFailure = { ok: false; kind: "http"; status: number; body: string | undefined };

export type ErrorTextResult<T = unknown> = ApiResult<T> | HttpTextFailure;

export type CallOptions = {
  // Set for the root route of a service, such as "/schemes".
  // Core answers 307 only when the path equals "/" + ApiRoutePrefix, the prefix of that service.
  // It sends the same path with "/" added, so the client adds the slash first.
  // SchemeServe.BaseApi/Middleware/CourtesyRedirect.cs:29-32, prefix from SchemeServe.BaseApi/Startup.cs:74-80,
  // prefix values such as "schemes" in SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:69.
  // A deeper route, such as "/schemes/12/questions", gets no redirect.
  collection?: boolean;
};

// Set errorBody to read the body text of a 400 into a BadRequestFailure. The client reads no other error body.
// Save sets it, so that it can read Core's validation errors.
export type ErrorBodyOptions = CallOptions & { errorBody: true };

// Set errorText to read the body text of any error status other than 401. The status write sets it, so that it can
// show Core's message (BaseApi/Middleware/BadRequestExceptionWriter.cs:58-60, ExceptionWriter.cs:34-56).
export type ErrorTextOptions = CallOptions & { errorText: true };

export type ApiClient = {
  get<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>>;
  post<T = unknown>(path: string, body: unknown, options: ErrorBodyOptions): Promise<ErrorBodyResult<T>>;
  post<T = unknown>(path: string, body: unknown, options: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  post<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  put<T = unknown>(path: string, body: unknown, options: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  put<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  patch<T = unknown>(path: string, body: unknown, options: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  patch<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  delete<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>>;
};

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

// A raw file as the body of a call, for POST /fileuploads/upload. Core reads the file from the request body and its
// name from the file-name header (FileUploadsApi/Controllers/FileUploadsController.cs:37-61). Only documents.ts sends
// one. The client sends the content as application/octet-stream, as dev request 12 does.
// timeoutMs replaces WRITE_TIMEOUT_MS for this call. The upload of a large lookup file sets it (slice 10 Task 10).
export class RawFile {
  constructor(
    readonly name: string,
    readonly content: Blob,
    readonly timeoutMs?: number,
  ) {}
}

// A header value that fetch and Core both take: printable ASCII only. fetch throws on a character above U+00FF, and that
// throw would look like a network failure after the send.
const HEADER_SAFE = /^[\x20-\x7e]+$/;

// The time limit of a write. A read has none. A save that never answers would keep the result "running" for ever.
export const WRITE_TIMEOUT_MS = 120_000;

// Before a write, the token must have the time limit of the write and this much more left. Core also uses the token after
// the write landed, for its calls to other services. The extra time covers an early refresh that fails (auth.ts).
const TOKEN_SPARE_MS = 60_000;

function writeTimeoutMs(body: unknown): number {
  return body instanceof RawFile && body.timeoutMs !== undefined ? body.timeoutMs : WRITE_TIMEOUT_MS;
}

// The header that Core uses as the CorrelationId of its Arden record of a call (SchemeServe.Core.Common/Constants.cs:8).
export const CORRELATION_HEADER = "x-ss-correlationid";
// The one switch of the header. Set it to false when a gateway refuses the header in a preflight.
const SEND_CORRELATION_ID: boolean = true;

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

function defaultFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}

// The route part, before the first "?", stays on the base.
// "//" can name another host. "..", "%2e", and "\" can step to another route.
// "%2f", "%5c", and "%25" can hide "/", "\", or a second encoding. A fragment has no meaning to the API.
// The URL parser removes tab, LF, and CR, so a control character or a space can hide "//" or "..".
// The route part has no "%" at all, so an escape cannot hide "/auth".
const UNSAFE_ROUTE = /[\x00-\x20\x7f%\\#]|\/\/|\.\./;

// The query part, after the first "?", holds only what encodeURIComponent makes from a value:
// unreserved characters, "=" and "&" between pairs, and %XX escapes.
// An escape such as %2F or %25 is safe here. The server decodes a query value once, as data,
// after it chose the route from the path. So the escape cannot change the route. "#" and a raw "/" are refused.
const SAFE_QUERY = /^(?:[A-Za-z0-9\-_.~=&]|%[0-9A-Fa-f]{2})*$/;

export function isSafePath(path: string): boolean {
  if (typeof path !== "string") return false;
  const query = path.indexOf("?");
  const route = query === -1 ? path : path.slice(0, query);
  return route.startsWith("/") && !UNSAFE_ROUTE.test(route) && (query === -1 || SAFE_QUERY.test(path.slice(query + 1)));
}

// The client never sends to /auth. auth.ts alone sends POST /auth/token and POST /auth/refresh.
export function isAuthRoute(path: string): boolean {
  return /^\/auth(?:[/?]|$)/i.test(path);
}

// Build the URL and check that the parser kept the origin and the route unchanged.
export function urlFor(base: string, route: string): string | undefined {
  let url: URL;
  try {
    url = new URL(route, base);
  } catch {
    return undefined;
  }
  // The pathname must equal the route part, and the search must equal the query part, as given.
  const query = route.indexOf("?");
  const path = query === -1 ? route : route.slice(0, query);
  const search = query === -1 ? "" : route.slice(query);
  if (url.origin !== base || url.pathname !== path || url.search !== search) return undefined;
  return url.href;
}

// Put exactly one slash at the end of the route, before any query string.
export function withTrailingSlash(path: string): string {
  const query = path.indexOf("?");
  const route = query === -1 ? path : path.slice(0, query);
  const rest = query === -1 ? "" : path.slice(query);
  return route.endsWith("/") ? path : `${route}/${rest}`;
}

// Which error body a call reads: none, the body of a 400 (errorBody), or the body of any error status but 401 (errorText).
type ErrorRead = "none" | "bad-request" | "any";

// jobId is the id of the usage job that the calls belong to (slice 14, The SchemeServe calls of a job). Each call of the
// client sends it, also the second try after a 401. Make one client for each job, so that a late call keeps its id. With
// no job id, or with a value that is not a GUID, the client sends no correlation header.
export type ApiClientOptions = { fetch?: FetchLike; jobId?: string };

export function createApiClient(session: Session, options: ApiClientOptions = {}): ApiClient {
  const send = options.fetch ?? defaultFetch;
  const correlationId = SEND_CORRELATION_ID && isGuid(options.jobId) ? options.jobId : undefined;

  // The line of the session log for one request (slice 13 Task 21). It has the route name and the result, and no text.
  // Core gives its correlation id in this header of the reply (SchemeServe.BaseApi/Middleware/RequestInfoHeader.cs:37).
  // Its CORS policy exposes no header (SchemeServe.BaseApi/Startup.cs:293-299), so the browser can hide it from the page.
  // The id that the client sent is the same id.
  function addLine(log: ReturnType<typeof startLine>, method: Method, route: string, result: ErrorBodyResult | HttpTextFailure, reply?: Response): void {
    log(() => {
      const given = reply?.headers.get(CORRELATION_HEADER);
      return {
        kind: "request",
        method,
        url: route,
        stage: !result.ok && NOT_SENT_FAILURES.has(result.kind as ApiFailureKind) ? "not-sent" : "sent",
        status: result.status,
        correlationId: isGuid(given) ? given : correlationId,
        ...(result.ok ? {} : { code: result.kind }),
      };
    });
  }

  async function call<T>(
    method: Method,
    path: string,
    body: unknown,
    callOptions: CallOptions & { errorBody?: boolean; errorText?: boolean } = {},
  ): Promise<ErrorBodyResult<T> | HttpTextFailure> {
    const refuse = (kind: ApiFailureKind): ApiResult<T> => {
      const result = { ok: false, kind } as const;
      addLine(startLine(session), method, path, result);
      return result;
    };
    const identity = session.current();
    if (identity === undefined) return refuse("signed-out");
    if (!isKnownBase(identity.base)) return refuse("unknown-base");
    if (!isSafePath(path)) return refuse("bad-path");
    if (isAuthRoute(path)) return refuse("auth-route");
    const route = callOptions.collection ? withTrailingSlash(path) : path;
    const url = urlFor(identity.base, route);
    if (url === undefined) return refuse("bad-path");
    if (!canSend(identity, method, route)) return refuse("read-only");
    if (body instanceof RawFile && !HEADER_SAFE.test(body.name)) return refuse("bad-path");

    // A write is never sent twice, so a write must not go with a token that is near its end. A GET can go again after a 401.
    const early = method === "GET" ? undefined : session.refreshEarly?.(writeTimeoutMs(body) + TOKEN_SPARE_MS);
    if (early) {
      await early;
      // The session ended during the refresh. SchemeServe did not get the write.
      if (session.current() === undefined) return refuse("signed-out");
      session.assertCurrent(identity);
    }

    const errorBody: ErrorRead = callOptions.errorText === true ? "any" : callOptions.errorBody === true ? "bad-request" : "none";
    const first = await attempt<T>(identity, method, url, body, errorBody);
    if (first.kind !== "unauthorized") return first.result;
    // A session without refresh, such as cookie mode, cannot get a new token from Core. Cookie mode reads the cookie
    // again: SchemeServe can set a new token from another tab. With no new token, the 401 ends the session.
    if (!session.refresh) {
      if (!session.readCookieAgain?.(first.token)) {
        session.signOut();
        return { ok: false, kind: "session-ended", status: 401 };
      }
      session.assertCurrent(identity);
      // A write is never sent twice, for the reason below. Later calls use the new token.
      if (method !== "GET") return { ok: false, kind: "unauthorized-after-send", status: 401 };
      const second = await attempt<T>(identity, method, url, body, errorBody);
      if (second.kind !== "unauthorized") return second.result;
      // The new token also got 401. End the session.
      session.signOut();
      return { ok: false, kind: "session-ended", status: 401 };
    }
    // A failed refresh ends the session. Report that before the identity check.
    if (!(await session.refresh(first.token))) return { ok: false, kind: "session-ended" };
    session.assertCurrent(identity);
    // A write is never sent twice. Core can answer 401 after the write landed: the read after a save calls other
    // services with the user's token (QSA/DAL/QuestionSetsData.cs:126-130, QSA/BLL/QuestionSetSerializerService.cs:146,
    // :608), and the exception writer keeps their status (BaseApi/Middleware/ExceptionWriter.cs:137-139).
    // The refresh still gives later calls the new token.
    if (method !== "GET") return { ok: false, kind: "unauthorized-after-send", status: 401 };
    return (await attempt<T>(identity, method, url, body, errorBody)).result;
  }

  // Each call goes through here. The count changes at the start and at the end of a write, also of a write that fails,
  // because the write may have landed (write-count.ts).
  async function counted<T>(...[method, path, body, callOptions]: Parameters<typeof call>): ReturnType<typeof call<T>> {
    if (method === "GET") return call<T>(method, path, body, callOptions);
    countWrite(session);
    try {
      return await call<T>(method, path, body, callOptions);
    } finally {
      countWrite(session);
    }
  }

  type Attempt<T> = { kind: "done"; result: ErrorBodyResult<T> | HttpTextFailure } | { kind: "unauthorized"; token: string; result: ApiResult<T> };

  // Each request goes through here, so the session log has one line for each request.
  async function attempt<T>(...[identity, method, url, body, errorBody]: [SessionIdentity, Method, string, unknown, ErrorRead]): Promise<Attempt<T>> {
    const log = startLine(session);
    let reply: Response | undefined;
    const done = await request<T>(identity, method, url, body, errorBody, (response) => void (reply = response));
    addLine(log, method, url, done.result, reply);
    return done;
  }

  async function request<T>(
    identity: SessionIdentity,
    method: Method,
    url: string,
    body: unknown,
    errorBody: ErrorRead,
    onReply: (response: Response) => void,
  ): Promise<Attempt<T>> {
    // Core treats a call without Authorization as a guest. So send no call without a token.
    const token = tokenOf(session);
    if (!token) return { kind: "done", result: { ok: false, kind: "no-token" } };
    const headers: Record<string, string> = { accept: "application/json", authorization: `Bearer ${token}` };
    if (correlationId !== undefined) headers[CORRELATION_HEADER] = correlationId;
    const init: RequestInit = { method, headers, redirect: "error", cache: "no-store" };
    if (method !== "GET") init.signal = AbortSignal.timeout(writeTimeoutMs(body));
    if (body instanceof RawFile) {
      headers["content-type"] = "application/octet-stream";
      headers["file-name"] = body.name;
      init.body = body.content;
    } else if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await send(url, init);
      onReply(response);
    } catch (error) {
      // A redirect also lands here, because redirect is "error".
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: isTimeout(error) ? "timeout" : "network" } };
    }
    session.assertCurrent(identity);

    const { status } = response;
    if (status === 401) return { kind: "unauthorized", token, result: { ok: false, kind: "unauthorized", status } };
    // Read the body of an error status only for a 400 to a call that set errorBody.
    if (!response.ok && errorBody === "any") {
      let errorText: string | undefined;
      try {
        errorText = await response.text();
      } catch {
        // The failure stays the same without the body.
      }
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: "http", status, body: errorText } };
    }
    if (status === 400 && errorBody === "bad-request") {
      let errorText: string | undefined;
      try {
        errorText = await response.text();
      } catch {
        // The failure stays the same without the body.
      }
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: "bad-request", status: 400, body: errorText } };
    }
    if (!response.ok) {
      const retryAfter = status === 429 ? response.headers.get("retry-after") : null;
      return { kind: "done", result: retryAfter === null ? { ok: false, kind: "http", status } : { ok: false, kind: "http", status, retryAfter } };
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      // The time limit of a write also covers the read of the body.
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: isTimeout(error) ? "timeout" : "network" } };
    }
    session.assertCurrent(identity);
    if (text === "") return { kind: "done", result: { ok: true, status, data: undefined as T } };
    try {
      return { kind: "done", result: { ok: true, status, data: JSON.parse(text) as T } };
    } catch {
      return { kind: "done", result: { ok: false, kind: "bad-json", status } };
    }
  }

  // A call without errorBody never gets a BadRequestFailure. This gives it the ApiResult type.
  async function plain<T>(method: Method, path: string, body: unknown, callOptions?: CallOptions): Promise<ApiResult<T>> {
    const result = await counted<T>(method, path, body, { ...callOptions, errorBody: false });
    return !result.ok && result.kind === "bad-request" ? { ok: false, kind: "http", status: 400 } : result;
  }

  function post<T = unknown>(path: string, body: unknown, callOptions: ErrorBodyOptions): Promise<ErrorBodyResult<T>>;
  function post<T = unknown>(path: string, body: unknown, callOptions: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  function post<T = unknown>(path: string, body?: unknown, callOptions?: CallOptions & { errorBody?: never; errorText?: never }): Promise<ApiResult<T>>;
  function post<T = unknown>(
    path: string,
    body?: unknown,
    callOptions?: CallOptions | ErrorBodyOptions | ErrorTextOptions,
  ): Promise<ErrorBodyResult<T> | HttpTextFailure> {
    if (callOptions !== undefined && "errorBody" in callOptions && callOptions.errorBody === true) {
      return counted<T>("POST", path, body, callOptions);
    }
    if (callOptions !== undefined && "errorText" in callOptions && callOptions.errorText === true) {
      return counted<T>("POST", path, body, callOptions);
    }
    return plain<T>("POST", path, body, callOptions);
  }

  // Slice 13 Task 27: the save of the notes reads the error text, so that it can show why Core refused the table.
  function put<T = unknown>(path: string, body: unknown, callOptions: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  function put<T = unknown>(path: string, body?: unknown, callOptions?: CallOptions & { errorText?: never }): Promise<ApiResult<T>>;
  function put<T = unknown>(path: string, body?: unknown, callOptions?: CallOptions | ErrorTextOptions): Promise<ErrorTextResult<T>> {
    if (callOptions !== undefined && "errorText" in callOptions && callOptions.errorText === true) {
      return counted<T>("PUT", path, body, callOptions) as Promise<ErrorTextResult<T>>;
    }
    return plain<T>("PUT", path, body, callOptions);
  }

  // Slice 10 Task 9: the endorsement update reads the error text, so that it can show Core's answer to its body.
  function patch<T = unknown>(path: string, body: unknown, callOptions: ErrorTextOptions): Promise<ErrorTextResult<T>>;
  function patch<T = unknown>(path: string, body?: unknown, callOptions?: CallOptions & { errorText?: never }): Promise<ApiResult<T>>;
  function patch<T = unknown>(path: string, body?: unknown, callOptions?: CallOptions | ErrorTextOptions): Promise<ErrorTextResult<T>> {
    if (callOptions !== undefined && "errorText" in callOptions && callOptions.errorText === true) {
      return counted<T>("PATCH", path, body, callOptions) as Promise<ErrorTextResult<T>>;
    }
    return plain<T>("PATCH", path, body, callOptions);
  }

  return {
    get: (path, callOptions) => plain("GET", path, undefined, callOptions),
    post,
    put,
    patch,
    delete: (path, callOptions) => plain("DELETE", path, undefined, callOptions),
  };
}
