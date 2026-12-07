import { ENVIRONMENTS, environmentFromHostname, isEnvironmentName } from "../domain/environments";
import { checkAccess, isLocalDev, type AccessAllowed } from "./access";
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
          : text(UNAVAILABLE_TEXT, 503);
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
