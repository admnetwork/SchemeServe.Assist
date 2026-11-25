export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const BASE_PATH = "/apps/assist";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "connect-src 'self' https://api.dev.schemeserve.com https://api.labs.schemeserve.com https://api.beta.schemeserve.com https://api.schemeserve.com",
  "font-src 'self' https://frontend.schemeserve.com",
  "style-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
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

// Vite builds with base /apps/assist/ into dist/, so dist/ holds the files
// without the prefix. Remove the prefix before the ASSETS lookup.
// Return null for a path outside /apps/assist.
function assetPath(pathname: string): string | null {
  if (pathname === BASE_PATH) return "/";
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length);
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = assetPath(url.pathname);
    if (path === null) {
      return withSecurityHeaders(new Response("Not found", { status: 404 }));
    }
    url.pathname = path;
    const response = await env.ASSETS.fetch(new Request(url, request));
    return withSecurityHeaders(response);
  },
};
