import type { BrowserContext, Route } from "@playwright/test";
import { ENVIRONMENTS } from "../../src/domain/environments";

// The strict mock router of the e2e tests (slice 5 Task 26). It carries over the conventions of the Mono harness
// (SchemeServe.Frontend.Mono/tests/playwright/helpers/mockApi.ts), not its code:
// - A mock file has the shape { openapi: { method, route }, data }. openapi.route is the real OpenAPI route of Core,
//   with its parameter names, relative to the API base.
// - A mock matches on the method and the route, narrowed by an optional query. The most specific mock wins. On a tie,
//   the mock listed first wins.
// - Every SchemeServe call must match a mock. An unmocked call is aborted and recorded, and the test fails with its URL.
// Two rules are new here:
// - The router covers the four API bases of Assist, because the tool's own login can pick any of them.
// - Every other request outside loopback is aborted and recorded too. So a test run sends no request off the machine.

export type MockFile = {
  openapi: { api?: string; method: string; route: string; tag?: string; status?: number };
  data: unknown;
  // Query values that the request must hold. Other query values are ignored.
  query?: Record<string, string>;
};

export type MockSession = {
  // "<METHOD> <URL>" of each SchemeServe call that matched no mock.
  unmocked: string[];
  // "<METHOD> <URL>" of each request to a host outside loopback that is not a SchemeServe API base.
  outside: string[];
};

export type RequestClass = { kind: "api" } | { kind: "loopback" } | { kind: "outside" };

const API_ORIGINS: ReadonlySet<string> = new Set(Object.values(ENVIRONMENTS).map((environment) => environment.base));

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

// The SchemeServe font files of src/ui/tokens.css. They are not test data. The router aborts them with no record, and
// the page uses its fallback font. They never leave the machine.
const QUIET_ABORTS: readonly RegExp[] = [/^https:\/\/frontend\.schemeserve\.com\/frontend\/fonts\/[^/]+\.woff2$/];

export function classify(url: URL): RequestClass {
  if (API_ORIGINS.has(url.origin)) return { kind: "api" };
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) return { kind: "loopback" };
  return { kind: "outside" };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A route template as a pattern of the whole path. Each {name} matches one path segment. The trailing slash is optional.
function routePattern(route: string): RegExp {
  const body = route
    .replace(/\/$/, "")
    .split(/(\{[^}]+\})/)
    .map((part) => (/^\{[^}]+\}$/.test(part) ? "[^/]+" : escapeRegExp(part)))
    .join("");
  return new RegExp(`^${body}/?$`);
}

function specificity(mock: MockFile): number {
  return Object.keys(mock.query ?? {}).length;
}

export function findMock(mocks: readonly MockFile[], method: string, url: URL): MockFile | undefined {
  return (
    mocks
      .filter((mock) => mock.openapi.method.toUpperCase() === method.toUpperCase())
      .filter((mock) => routePattern(mock.openapi.route).test(url.pathname))
      .filter((mock) => Object.entries(mock.query ?? {}).every(([key, value]) => url.searchParams.get(key) === value))
      // A stable sort: on a tie, the mock listed first wins.
      .sort((a, b) => specificity(b) - specificity(a))[0]
  );
}

// The failure text of a session, or null when every SchemeServe call matched a mock and no request left loopback.
export function unmockedReport(session: MockSession): string | null {
  const parts: string[] = [];
  if (session.unmocked.length > 0) parts.push(`SchemeServe calls with no mock:\n${session.unmocked.join("\n")}`);
  if (session.outside.length > 0) parts.push(`Requests outside loopback:\n${session.outside.join("\n")}`);
  return parts.length === 0 ? null : parts.join("\n");
}

// The headers of a cross-origin reply. The API client sends a bearer token and JSON, so the browser sends a preflight.
function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "access-control-allow-origin": origin ?? "*",
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
    "access-control-allow-headers": "authorization, content-type, accept",
    vary: "Origin",
  };
}

// Serves each SchemeServe call from mocks, and aborts and records each other request outside loopback. onFailure gets
// the report at the first failure, so a test can stop at once with the URL instead of a timeout.
export async function applyMocks(context: BrowserContext, mocks: readonly MockFile[], onFailure: (report: string) => void = () => {}): Promise<MockSession> {
  const session: MockSession = { unmocked: [], outside: [] };
  await context.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const kind = classify(url).kind;
    if (kind === "loopback") return route.fallback();
    if (kind === "outside") {
      if (!QUIET_ABORTS.some((pattern) => pattern.test(url.href))) {
        session.outside.push(`${method} ${url.href}`);
        onFailure(unmockedReport(session)!);
      }
      return route.abort("blockedbyclient");
    }
    const origin = request.headers()["origin"] ?? null;
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: corsHeaders(origin) });
    const mock = findMock(mocks, method, url);
    if (!mock) {
      session.unmocked.push(`${method} ${url.href}`);
      console.error(`e2e mocks: no mock for ${method} ${url.href}`);
      onFailure(unmockedReport(session)!);
      return route.abort("failed");
    }
    const status = mock.openapi.status ?? 200;
    return route.fulfill({
      status,
      headers: { ...corsHeaders(origin), "content-type": "application/json" },
      // A 204 has no body.
      body: status === 204 ? "" : JSON.stringify(mock.data),
    });
  });
  return session;
}
