import { canSend } from "./allowlist";
import type { FetchLike } from "./auth";
import { isKnownBase } from "./environments";
import type { Session, SessionIdentity } from "./session";
import { tokenOf } from "./token-access";

export type ApiFailureKind =
  | "signed-out"
  | "unknown-base"
  | "bad-path"
  | "auth-route"
  | "read-only"
  | "no-token"
  | "network"
  | "unauthorized"
  | "session-ended"
  | "http"
  | "bad-json";

export type ApiResult<T = unknown> =
  | { ok: true; status: number; data: T }
  | { ok: false; kind: ApiFailureKind; status?: number; body?: string };

export type CallOptions = {
  // Set for the root route of a service, such as "/schemes".
  // Core answers 307 only when the path equals "/" + ApiRoutePrefix, the prefix of that service.
  // It sends the same path with "/" added, so the client adds the slash first.
  // SchemeServe.BaseApi/Middleware/CourtesyRedirect.cs:29-32, prefix from SchemeServe.BaseApi/Startup.cs:74-80,
  // prefix values such as "schemes" in SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:69.
  // A deeper route, such as "/schemes/12/questions", gets no redirect.
  collection?: boolean;
  // Set to keep the body text of an error status other than 401, as "body" on the failure.
  // Save sets it, so that it can read the errors of a 400. Other calls get no platform text.
  errorBody?: boolean;
};

export type ApiClient = {
  get<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>>;
  post<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  put<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  patch<T = unknown>(path: string, body?: unknown, options?: CallOptions): Promise<ApiResult<T>>;
  delete<T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>>;
};

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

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

export function createApiClient(session: Session, options: { fetch?: FetchLike } = {}): ApiClient {
  const send = options.fetch ?? defaultFetch;

  async function call<T>(method: Method, path: string, body: unknown, callOptions: CallOptions = {}): Promise<ApiResult<T>> {
    const identity = session.current();
    if (identity === undefined) return { ok: false, kind: "signed-out" };
    if (!isKnownBase(identity.base)) return { ok: false, kind: "unknown-base" };
    if (!isSafePath(path)) return { ok: false, kind: "bad-path" };
    if (isAuthRoute(path)) return { ok: false, kind: "auth-route" };
    const route = callOptions.collection ? withTrailingSlash(path) : path;
    const url = urlFor(identity.base, route);
    if (url === undefined) return { ok: false, kind: "bad-path" };
    if (!canSend(identity, method, route)) return { ok: false, kind: "read-only" };

    const first = await attempt<T>(identity, method, url, body, callOptions);
    if (first.kind !== "unauthorized") return first.result;
    // A session without refresh, such as cookie mode, cannot get a new token. A 401 ends it.
    if (!session.refresh) {
      session.signOut();
      return { ok: false, kind: "session-ended", status: 401 };
    }
    // A failed refresh ends the session. Report that before the identity check.
    if (!(await session.refresh(first.token))) return { ok: false, kind: "session-ended" };
    session.assertCurrent(identity);
    return (await attempt<T>(identity, method, url, body, callOptions)).result;
  }

  type Attempt<T> = { kind: "done"; result: ApiResult<T> } | { kind: "unauthorized"; token: string; result: ApiResult<T> };

  async function attempt<T>(
    identity: SessionIdentity,
    method: Method,
    url: string,
    body: unknown,
    callOptions: CallOptions,
  ): Promise<Attempt<T>> {
    // Core treats a call without Authorization as a guest. So send no call without a token.
    const token = tokenOf(session);
    if (!token) return { kind: "done", result: { ok: false, kind: "no-token" } };
    const headers: Record<string, string> = { accept: "application/json", authorization: `Bearer ${token}` };
    const init: RequestInit = { method, headers, redirect: "error", cache: "no-store" };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await send(url, init);
    } catch {
      // A redirect also lands here, because redirect is "error".
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: "network" } };
    }
    session.assertCurrent(identity);

    const { status } = response;
    if (status === 401) return { kind: "unauthorized", token, result: { ok: false, kind: "unauthorized", status } };
    if (!response.ok) {
      if (!callOptions.errorBody) return { kind: "done", result: { ok: false, kind: "http", status } };
      let errorText: string | undefined;
      try {
        errorText = await response.text();
      } catch {
        // The failure stays the same without the body.
      }
      session.assertCurrent(identity);
      if (errorText === undefined) return { kind: "done", result: { ok: false, kind: "http", status } };
      return { kind: "done", result: { ok: false, kind: "http", status, body: errorText } };
    }

    let text: string;
    try {
      text = await response.text();
    } catch {
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: "network" } };
    }
    session.assertCurrent(identity);
    if (text === "") return { kind: "done", result: { ok: true, status, data: undefined as T } };
    try {
      return { kind: "done", result: { ok: true, status, data: JSON.parse(text) as T } };
    } catch {
      return { kind: "done", result: { ok: false, kind: "bad-json", status } };
    }
  }

  return {
    get: (path, options) => call("GET", path, undefined, options),
    post: (path, body, options) => call("POST", path, body, options),
    put: (path, body, options) => call("PUT", path, body, options),
    patch: (path, body, options) => call("PATCH", path, body, options),
    delete: (path, options) => call("DELETE", path, undefined, options),
  };
}
