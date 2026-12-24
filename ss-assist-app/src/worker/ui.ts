// The UI Worker entry (slice 14, Phase 0). It checks the host, gates each page on the session route of the API Worker,
// forwards each API path to the API Worker, and serves the static files.
// The built CSS files are the one exception to the page gate: see publicCss.
// This Worker binds no key. The API Worker makes each access decision.

import { CLARITY_META_NAME, isClarityProjectId } from "../domain/clarity";
import { CHAT_META_NAME, CHAT_META_ON } from "../domain/chat/flag";
import { ENVIRONMENTS, environmentFromHostname, isEnvironmentName } from "../domain/environments";
import { isLocalDev } from "./access";
import {
  API_PATH,
  DENIED_TEXT,
  UNAVAILABLE_TEXT,
  assetPath,
  isApiPath,
  isHashedAsset,
  json,
  text,
  withPrivateCache,
  withSecurityHeaders,
} from "./headers";

type Binding = { fetch(request: Request): Promise<Response> };

export interface UiEnv {
  // The service binding to the API Worker.
  API: Binding;
  ASSETS: Binding;
  DEPLOYMENT_ENV: string;
  // The Clarity project id. Absent means that Clarity is off.
  CLARITY_PROJECT_ID?: string;
  // "true" turns the chat on (slice 13 Task 10). Each other value leaves it off.
  CHAT_ENABLED?: string;
}

// The page gate. Send only the Cookie and the Origin of the request to the session route. The access check refuses an
// untrusted Origin, as for a page request today. Only a 200 lets the page through.
// A 401 or a 403 gives the denial text of its error. Any other reply, or a failed call, gives the unavailable text.
async function pageGate(request: Request, env: UiEnv, url: URL): Promise<Response | null> {
  const headers = new Headers();
  for (const name of ["Cookie", "Origin"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  let reply: Response;
  try {
    reply = await env.API.fetch(new Request(`${url.origin}${API_PATH}/session`, { method: "GET", headers }));
  } catch {
    return text(UNAVAILABLE_TEXT, 503);
  }
  // Only a 403 needs the body. Cancel any other body so that the binding can release it.
  // A failed cancel must not stop the reply to the person.
  if (reply.status !== 403) await reply.body?.cancel().catch(() => {});
  if (reply.status === 200) return null;
  if (reply.status === 401) return text(DENIED_TEXT.unauthenticated, 401);
  if (reply.status === 403) {
    const error = await reply
      .json()
      .then((body) => (body as { error?: unknown } | null)?.error)
      .catch(() => undefined);
    return text(error === "limited-token" ? DENIED_TEXT["limited-token"] : DENIED_TEXT.forbidden, 403);
  }
  return text(UNAVAILABLE_TEXT, 503);
}

// Write meta tags into the head of a page. A Clarity id holds letters and digits only, and each other part is a fixed text,
// so no part needs an escape.
// The body changes, so the length and the tag of the built file no longer apply.
async function withMeta(response: Response, tags: readonly { name: string; content: string }[]): Promise<Response> {
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  const body = html.replace("</head>", `${tags.map(({ name, content }) => `<meta name="${name}" content="${content}" />`).join("")}</head>`);
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

// Clarity does not record the CSS of a page. Its replay loads each CSS file from our host with no session, so the built
// CSS files are public (Nic, 2026-12-22). They hold styles only. Any other answer gives null, and the page gate then
// applies: the assets layer serves the page for a path that is no file.
const CSS_FILE = /^\/assets\/[A-Za-z0-9_.-]+\.css$/;

async function publicCss(request: Request, env: UiEnv, url: URL, path: string): Promise<Response | null> {
  if (!CSS_FILE.test(path) || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const target = new URL(url);
  target.pathname = path;
  const headers = new Headers(request.headers);
  headers.delete("Cookie");
  const response = await env.ASSETS.fetch(new Request(target, { method: request.method, headers }));
  const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
  // A 304 has no type. It confirms a copy that the browser already has.
  if (response.status !== 304 && !(response.status === 200 && type.startsWith("text/css"))) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const publicHeaders = new Headers(response.headers);
  publicHeaders.set("Cache-Control", "public, max-age=31536000, immutable");
  publicHeaders.set("Access-Control-Allow-Origin", "*");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: publicHeaders });
}

export default {
  async fetch(request: Request, env: UiEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = assetPath(url.pathname);
    if (path === null) {
      return withSecurityHeaders(text("Not found", 404), []);
    }

    // Local dev mode skips the host check and the page gate.
    // The own-login panel picks the environment, so all four bases are allowed.
    const local = isLocalDev(url, env);
    let bases: readonly string[] = Object.values(ENVIRONMENTS).map((environment) => environment.base);
    if (!local) {
      const environment = environmentFromHostname(url.hostname);
      if (environment === undefined || !isEnvironmentName(env.DEPLOYMENT_ENV) || environment !== env.DEPLOYMENT_ENV) {
        return withSecurityHeaders(text("Not found", 404), []);
      }
      bases = [ENVIRONMENTS[environment].base];
    }

    // The API Worker checks the access and sets the headers of its reply. Give the reply back as it is.
    if (isApiPath(url.pathname)) {
      try {
        return await env.API.fetch(request);
      } catch {
        return withSecurityHeaders(json({ error: "access_unavailable" }, 503), bases);
      }
    }

    const css = await publicCss(request, env, url, path);
    if (css !== null) return withSecurityHeaders(css, bases);

    if (!local) {
      const denied = await pageGate(request, env, url);
      if (denied !== null) return withSecurityHeaders(denied, bases);
    }

    // The Clarity id and hosts go out only after a passed page gate, and only when the configuration gives an id.
    const clarityId = isClarityProjectId(env.CLARITY_PROJECT_ID) ? env.CLARITY_PROJECT_ID : undefined;
    // ASSETS needs no cookie. Remove it so that the token goes nowhere past the gate.
    url.pathname = path;
    const headers = new Headers(request.headers);
    headers.delete("Cookie");
    let response = await env.ASSETS.fetch(new Request(url, { method: request.method, headers }));
    // The two entry URLs and index.html serve the built HTML, not a download.
    const serveAppShell = response.status === 200 && (path === "/" || path === "/index.html");
    // The assets layer also serves the page for a path that is no file, such as /cases/1.
    const isPage = serveAppShell || (response.status === 200 && (response.headers.get("Content-Type") ?? "").toLowerCase().startsWith("text/html"));
    const tags = [
      ...(clarityId === undefined ? [] : [{ name: CLARITY_META_NAME, content: clarityId }]),
      ...(env.CHAT_ENABLED === "true" ? [{ name: CHAT_META_NAME, content: CHAT_META_ON }] : []),
    ];
    if (tags.length > 0 && isPage) response = await withMeta(response, tags);
    return withSecurityHeaders(withPrivateCache(response, isHashedAsset(path, response)), bases, serveAppShell, clarityId !== undefined);
  },
};
