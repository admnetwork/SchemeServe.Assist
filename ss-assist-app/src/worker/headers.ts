// The security headers, the cache headers, and the response helpers that the UI entry (ui.ts) and the API entry
// (index.ts) share.

import { ENVIRONMENTS, TEMPLATE_FILE_ORIGINS } from "../domain/environments";

export const BASE_PATH = "/apps/assist";
export const API_PATH = `${BASE_PATH}/api`;

export const DENIED_TEXT = {
  unauthenticated: "Sign in to SchemeServe first.",
  forbidden: "You do not have access to SchemeServe Assist.",
  "limited-token":
    "Your SchemeServe sign-in is limited. Set up two-factor sign-in in SchemeServe, sign in again, then reload this page.",
} as const;

export const UNAVAILABLE_TEXT = "SchemeServe Assist is not available now.";

// connect-src holds 'self', the given API bases, and the storage account of each of those bases, once each. The
// template export reads each file from the signed link that Core gives (slice 7 Task 13,
// DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85). Only the account of an allowed environment is allowed, never
// a wildcard of blob.core.windows.net, which any storage account matches. The browser sends no token and no cookie to it
// (src/client/library.ts, readTemplateFile).
// With a Clarity project id, the policy also allows the hosts that Microsoft lists for Clarity: the script, its
// collect requests, and its images. With no id, the policy does not change.
const CLARITY_HOSTS = ["https://*.clarity.ms", "https://c.bing.com"];

function contentSecurityPolicy(bases: readonly string[], clarity = false): string {
  const files = Object.values(ENVIRONMENTS)
    .filter((environment) => bases.includes(environment.base))
    .map((environment) => TEMPLATE_FILE_ORIGINS[environment.name]);
  const extra = clarity ? CLARITY_HOSTS : [];
  const connect = ["'self'", ...bases, ...new Set(files), ...extra];
  return [
    "default-src 'self'",
    ...(clarity ? [`script-src 'self' ${extra.join(" ")}`, `img-src 'self' ${extra.join(" ")}`] : []),
    `connect-src ${connect.join(" ")}`,
    "font-src 'self' https://frontend.schemeserve.com",
    "style-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}

export function withSecurityHeaders(response: Response, bases: readonly string[], serveAppShell = false, clarity = false): Response {
  const headers = new Headers(response.headers);
  if (serveAppShell) {
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.delete("Content-Disposition");
  }
  headers.set("Content-Security-Policy", contentSecurityPolicy(bases, clarity));
  headers.set("X-Content-Type-Options", "nosniff");
  // ASSETS sees the path without the prefix. A root-relative redirect from
  // ASSETS must get the prefix back, or it sends the browser out of the app.
  const location = headers.get("Location");
  if (location?.startsWith("/") && !location.startsWith("//")) {
    headers.set("Location", `${BASE_PATH}${location}`);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// After a passed access check, the answer depends on the cookie. A shared cache must not keep it.
// A hashed file under /assets/ may stay in the browser cache. HTML and API answers must not.
// no-transform on a page stops Cloudflare from adding its Web Analytics script (static.cloudflareinsights.com), which the
// policy refuses, so the console showed an error on each load
// (https://developers.cloudflare.com/web-analytics/get-started/).
export function withPrivateCache(response: Response, immutable: boolean): Response {
  const headers = new Headers(response.headers);
  const isPage = (headers.get("Content-Type") ?? "").toLowerCase().startsWith("text/html");
  headers.set("Cache-Control", immutable ? "private, max-age=31536000, immutable" : `private, no-store${isPage ? ", no-transform" : ""}`);
  const vary = headers.get("Vary");
  if (!vary?.split(",").some((value) => value.trim().toLowerCase() === "cookie")) {
    headers.set("Vary", vary ? `${vary}, Cookie` : "Cookie");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function isHashedAsset(path: string, response: Response): boolean {
  const type = response.headers.get("Content-Type") ?? "";
  return path.startsWith("/assets/") && response.status === 200 && !type.toLowerCase().startsWith("text/html");
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Vite builds with base /apps/assist/ into dist/, so dist/ holds the files
// without the prefix. Remove the prefix before the ASSETS lookup.
// Return null for a path outside /apps/assist.
export function assetPath(pathname: string): string | null {
  if (pathname === BASE_PATH) return "/";
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length);
  return null;
}

export function isApiPath(pathname: string): boolean {
  return pathname === API_PATH || pathname.startsWith(`${API_PATH}/`);
}
