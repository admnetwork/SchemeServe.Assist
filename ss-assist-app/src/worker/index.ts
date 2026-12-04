import { ENVIRONMENTS, environmentFromHostname, isEnvironmentName, TEMPLATE_FILE_ORIGINS } from "../domain/environments";
import { checkAccess, isLocalDev, type AccessAllowed } from "./access";
import { loadAccessConfig, type KeyEnv } from "./keys";
import { workersAiDecider, workersAiModel, type ModelEnv } from "./model";
import { act } from "./routes/act";
import { convert } from "./routes/convert";
import { clarityProjectId, session } from "./routes/session";

export interface Env extends KeyEnv, ModelEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DEPLOYMENT_ENV: string;
  // The Clarity project id. Absent means that Clarity is off. wrangler.toml sets none (slice 2a Task 19).
  CLARITY_PROJECT_ID?: string;
}

const BASE_PATH = "/apps/assist";
const API_PATH = `${BASE_PATH}/api`;

const DENIED_TEXT = {
  unauthenticated: "Sign in to SchemeServe first.",
  forbidden: "You do not have access to SchemeServe Assist.",
  "limited-token":
    "Your SchemeServe sign-in is limited. Set up two-factor sign-in in SchemeServe, sign in again, then reload this page.",
} as const;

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

function withSecurityHeaders(response: Response, bases: readonly string[], serveAppShell = false, clarity = false): Response {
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
function withPrivateCache(response: Response, immutable: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", immutable ? "private, max-age=31536000, immutable" : "private, no-store");
  const vary = headers.get("Vary");
  if (!vary?.split(",").some((value) => value.trim().toLowerCase() === "cookie")) {
    headers.set("Vary", vary ? `${vary}, Cookie` : "Cookie");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isHashedAsset(path: string, response: Response): boolean {
  const type = response.headers.get("Content-Type") ?? "";
  return path.startsWith("/assets/") && response.status === 200 && !type.toLowerCase().startsWith("text/html");
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Vite builds with base /apps/assist/ into dist/, so dist/ holds the files
// without the prefix. Remove the prefix before the ASSETS lookup.
// Return null for a path outside /apps/assist.
function assetPath(pathname: string): string | null {
  if (pathname === BASE_PATH) return "/";
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length);
  return null;
}

function isApiPath(pathname: string): boolean {
  return pathname === API_PATH || pathname.startsWith(`${API_PATH}/`);
}

async function api(request: Request, env: Env, pathname: string, access: AccessAllowed | "local"): Promise<Response> {
  if (pathname === `${API_PATH}/session`) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    return json(session(access, clarityProjectId(env.CLARITY_PROJECT_ID)));
  }
  if (pathname === `${API_PATH}/act`) {
    const result = await act(request, env, access, workersAiModel(env), workersAiDecider(env));
    return json(result.body, result.status);
  }
  if (pathname === `${API_PATH}/convert`) {
    const result = await convert(request, env, access);
    return json(result.body, result.status);
  }
  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = assetPath(url.pathname);
    if (path === null) {
      return withSecurityHeaders(text("Not found", 404), []);
    }

    // Local dev mode skips the host check and the access check.
    // The own-login panel picks the environment, so all four bases are allowed.
    const local = isLocalDev(url, env);
    let access: AccessAllowed | "local" = "local";
    let bases: readonly string[] = Object.values(ENVIRONMENTS).map((environment) => environment.base);

    if (!local) {
      const environment = environmentFromHostname(url.hostname);
      if (environment === undefined || !isEnvironmentName(env.DEPLOYMENT_ENV) || environment !== env.DEPLOYMENT_ENV) {
        return withSecurityHeaders(text("Not found", 404), []);
      }
      bases = [ENVIRONMENTS[environment].base];

      let result;
      try {
        result = await checkAccess(request, env, await loadAccessConfig(env));
      } catch {
        // The loader error holds no key text. Do not log it.
        const body = isApiPath(url.pathname)
          ? json({ error: "access_unavailable" }, 503)
          : text("SchemeServe Assist is not available now.", 503);
        return withSecurityHeaders(body, bases);
      }
      if (!result.ok) {
        const body = isApiPath(url.pathname)
          ? json({ error: result.error }, result.status)
          : text(DENIED_TEXT[result.error], result.status);
        return withSecurityHeaders(body, bases);
      }
      access = result;
    }

    // Clarity hosts go in the policy only after a passed access check, and only when the configuration gives an id.
    const clarity = clarityProjectId(env.CLARITY_PROJECT_ID) !== undefined;
    if (isApiPath(url.pathname)) {
      return withSecurityHeaders(withPrivateCache(await api(request, env, url.pathname, access), false), bases, false, clarity);
    }

    // ASSETS needs no cookie. Remove it so that the token goes nowhere past this check.
    url.pathname = path;
    const headers = new Headers(request.headers);
    headers.delete("Cookie");
    const response = await env.ASSETS.fetch(new Request(url, { method: request.method, headers }));
    // The two entry URLs and index.html serve the built HTML, not a download.
    const serveAppShell = response.status === 200 && (path === "/" || path === "/index.html");
    return withSecurityHeaders(withPrivateCache(response, isHashedAsset(path, response)), bases, serveAppShell, clarity);
  },
};
