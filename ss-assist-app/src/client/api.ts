import { canSend } from "./allowlist";
import type { FetchLike } from "./auth";
import { isKnownBase } from "./environments";
import type { Session, SessionIdentity } from "./session";

export type ApiFailureKind =
  | "signed-out"
  | "unknown-base"
  | "bad-path"
  | "read-only"
  | "no-token"
  | "network"
  | "unauthorized"
  | "session-ended"
  | "http"
  | "bad-json";

export type ApiResult<T = unknown> =
  | { ok: true; status: number; data: T }
  | { ok: false; kind: ApiFailureKind; status?: number };

export type CallOptions = {
  // Set for a collection route. Core answers 307 when a collection route has no trailing slash.
  // SchemeServe.BaseApi/Middleware/CourtesyRedirect.cs:29-33
  collection?: boolean;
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

// A path stays on the base. "//" can name another host. "..", "%2e", and "\" can step to another route.
// A fragment has no meaning to the API. A query string is allowed.
export function isSafePath(path: string): boolean {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.includes("//") &&
    !path.includes("..") &&
    !/%2e/i.test(path) &&
    !path.includes("\\") &&
    !path.includes("#")
  );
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
    const route = callOptions.collection ? withTrailingSlash(path) : path;
    if (!canSend(identity, method, route)) return { ok: false, kind: "read-only" };

    const first = await attempt<T>(identity, method, route, body);
    if (first.kind !== "unauthorized") return first.result;
    if (!session.refresh) return first.result;
    // A failed refresh ends the session. Report that before the identity check.
    if (!(await session.refresh(first.token))) return { ok: false, kind: "session-ended" };
    session.assertCurrent(identity);
    return (await attempt<T>(identity, method, route, body)).result;
  }

  type Attempt<T> = { kind: "done"; result: ApiResult<T> } | { kind: "unauthorized"; token: string; result: ApiResult<T> };

  async function attempt<T>(identity: SessionIdentity, method: Method, route: string, body: unknown): Promise<Attempt<T>> {
    // Core treats a call without Authorization as a guest. So send no call without a token.
    const token = session.accessToken();
    if (!token) return { kind: "done", result: { ok: false, kind: "no-token" } };
    const headers: Record<string, string> = { accept: "application/json", authorization: `Bearer ${token}` };
    const init: RequestInit = { method, headers, redirect: "error" };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await send(`${identity.base}${route}`, init);
    } catch {
      // A redirect also lands here, because redirect is "error".
      session.assertCurrent(identity);
      return { kind: "done", result: { ok: false, kind: "network" } };
    }
    session.assertCurrent(identity);

    const { status } = response;
    if (status === 401) return { kind: "unauthorized", token, result: { ok: false, kind: "unauthorized", status } };
    if (!response.ok) return { kind: "done", result: { ok: false, kind: "http", status } };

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
