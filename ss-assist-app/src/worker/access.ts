// Verify the ss_access cookie as an RS512 JWT with Web Crypto.
// The method follows workers/api-framework/src/security.ts in the Workers repo.
// This module never logs, stores, or forwards the token. It never throws for a bad token.

import type { AccessConfig } from "./keys";

export const ALLOWED_GROUPS: readonly string[] = ["Administrators", "AdmSuperUsers"];

export type AccessEnv = { DEPLOYMENT_ENV: string };

// accountId is the MasterAccountId claim, or null when the claim is absent or not a positive id.
export type AccessAllowed = { ok: true; userId: number; accountId: number | null; accessGroup: string; environment: string };
export type AccessDenied = { ok: false; status: 401 | 403; error: "unauthenticated" | "forbidden" | "limited-token" };
export type AccessResult = AccessAllowed | AccessDenied;

const NBF_SKEW_SECONDS = 30;
const MAX_TOKEN_LENGTH = 64 * 1024;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const UNAUTHENTICATED: AccessDenied = { ok: false, status: 401, error: "unauthenticated" };
const FORBIDDEN: AccessDenied = { ok: false, status: 403, error: "forbidden" };
const LIMITED_TOKEN: AccessDenied = { ok: false, status: 403, error: "limited-token" };

// Only a FULL token gets the permissions of its access group. Core gives a GRACE token when the user has no
// two-factor method, and that token can only log out and edit the user. Every other token type is also limited.
// SchemeServe.Libs/SchemeServe.Core.Auth/Authentication/Jwt/JwtToken.cs:14-22
// SchemeServe.AuthApi/Services/JwtTokenServiceWithSitesApiAccess.cs:153-156
// SchemeServe.BaseApi/Auth/Services/JwtTokenService.cs:210-228
// SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudRequirementHandler.cs:139-158
export const FULL_TOKEN_TYPE = "FULL";

// Local dev mode: dev, over HTTP, on a loopback host. In any other case the checks run.
export function isLocalDev(url: URL, env: AccessEnv): boolean {
  return env.DEPLOYMENT_ENV === "dev" && url.protocol === "http:" && LOOPBACK.has(url.hostname);
}

// A request with no Origin is a same-origin navigation. Otherwise the Origin must be an
// HTTPS SchemeServe origin with no port, or HTTP loopback on dev.
function trustedOrigin(origin: string | null, env: AccessEnv): boolean {
  if (origin === null) return true;
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    if (isLocalDev(url, env)) return true;
    return url.protocol === "https:" && !url.port && /^(?:[a-z0-9-]+\.)*schemeserve\.com$/i.test(url.hostname);
  } catch {
    return false;
  }
}

// Cookie rule. The browser client in Task 5 must use the same rule:
// - Read the token from the Cookie header only.
// - Split the header on ";" and trim each entry.
// - An entry that starts with "ss_access=" is an ss_access entry.
// - If there is no ss_access entry, or there are two or more, there is no token. The answer is 401.
//   Two entries can come from different paths or domains, and the browser gives no way to know which one is correct.
// - An empty value is no token.
function cookieToken(request: Request): string | null {
  const header = request.headers.get("Cookie");
  if (header === null) return null;
  const entries = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("ss_access="));
  if (entries.length !== 1) return null;
  const value = entries[0].slice("ss_access=".length);
  return value ? value : null;
}

function decode(segment: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new Error();
  return Uint8Array.from(atob(segment.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function object(segment: string): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(decode(segment)));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
  return value as Record<string, unknown>;
}

function numericDate(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value))) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function audienceMatches(aud: unknown, expected: string): boolean {
  if (aud === expected) return true;
  return Array.isArray(aud) && aud.every((value) => typeof value === "string") && aud.includes(expected);
}

// Return the claims of a valid token, or null.
async function verify(token: string, config: AccessConfig, now: number): Promise<Record<string, unknown> | null> {
  if (token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = object(headerPart);
  const claims = object(payloadPart);
  if (header.alg !== "RS512" || header.crit !== undefined) return null;
  if (header.kid !== undefined && typeof header.kid !== "string") return null;

  const exp = numericDate(claims.exp);
  const nbf = claims.nbf === undefined ? 0 : numericDate(claims.nbf);
  if (exp === null || exp <= now) return null;
  if (nbf === null || nbf > now + NBF_SKEW_SECONDS) return null;
  if (claims.iss !== config.issuer) return null;
  if (!audienceMatches(claims.aud, config.audience)) return null;

  // Key rotation: a token with a kid uses only the key with that id. A token with no kid
  // tries each key in its validity window.
  const candidates = config.keys.filter(
    (key) => key.notBefore <= now && key.expiresAt > now && (header.kid === undefined || key.keyId === header.kid),
  );
  const signature = decode(signaturePart);
  const data = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  for (const candidate of candidates) {
    if (await crypto.subtle.verify("RSASSA-PKCS1-v1_5", candidate.key, signature, data)) return claims;
  }
  return null;
}

function positiveId(claims: Record<string, unknown>, names: string[]): number | null {
  const values = names
    .filter((name) => claims[name] !== undefined)
    .map((name) => {
      const value = claims[name];
      if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return NaN;
      return Number(value);
    });
  if (!values.length) return null;
  const first = values[0];
  const valid = values.every((value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647 && value === first);
  return valid ? first : null;
}

export async function checkAccess(
  request: Request,
  env: AccessEnv,
  config: AccessConfig,
  now: number = Date.now() / 1000,
): Promise<AccessResult> {
  if (!trustedOrigin(request.headers.get("Origin"), env)) return UNAUTHENTICATED;
  const token = cookieToken(request);
  if (token === null) return UNAUTHENTICATED;

  let claims: Record<string, unknown> | null;
  try {
    claims = await verify(token, config, now);
  } catch {
    // A decode, JSON, or crypto error. Do not keep the error: it can hold token text.
    return UNAUTHENTICATED;
  }
  if (claims === null) return UNAUTHENTICATED;

  const userId = positiveId(claims, ["UserId", "userId", "sub"]);
  if (userId === null) return UNAUTHENTICATED;
  const accessGroup = claims.AccessGroup ?? claims.accessGroup;
  if (typeof accessGroup !== "string" || !accessGroup.trim()) return UNAUTHENTICATED;
  const groups = accessGroup.split(/[,\s|]+/).filter(Boolean);
  if (!groups.some((group) => ALLOWED_GROUPS.includes(group))) return FORBIDDEN;
  if (claims.TokenType !== FULL_TOKEN_TYPE) return LIMITED_TOKEN;

  const accountId = positiveId(claims, ["MasterAccountId"]);
  return { ok: true, userId, accountId, accessGroup, environment: env.DEPLOYMENT_ENV };
}

// Origin rule of a POST route (act and convert). A browser sends Origin on each fetch POST. A request with no Origin gives 403.
// - Not local: Origin must equal the origin of the request URL. Another trusted SchemeServe origin is refused.
// - Local dev mode: the page is on the Vite server and Vite sends the call on to wrangler, so the two ports differ.
//   Origin must then be an HTTP loopback origin on dev (isLocalDev), on any port.
export function originAllowed(request: Request, url: URL, env: AccessEnv, local: boolean): boolean {
  const origin = request.headers.get("Origin");
  if (origin === null) return false;
  if (!local) return origin === url.origin;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && isLocalDev(parsed, env);
  } catch {
    return false;
  }
}
