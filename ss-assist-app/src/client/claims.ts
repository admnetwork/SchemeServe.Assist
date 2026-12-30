// Core binds MasterAccountId with [Range(1, int.MaxValue)].
// SchemeServe.BaseApi/Auth/Models/UserCredentials.cs:11-12
const MAX_ID = 2147483647;

export function isAccountId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_ID;
}

// Read the claims of a token. The browser does not check the signature.
// Core checks it on each call. In cookie mode, the Worker also checks it before it serves the page.
export function claimsOf(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const text = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(text, (char) => char.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return claims !== null && typeof claims === "object" ? (claims as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

// Core writes each id claim as a decimal string.
// SchemeServe.BaseApi/Auth/Services/JwtTokenService.cs:496-498
export function idClaim(claims: Record<string, unknown>, name: string): number | undefined {
  const value = claims[name];
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) return undefined;
  const id = Number(value);
  return isAccountId(id) ? id : undefined;
}

// The user id and the account id of a token, or undefined when either claim is missing or invalid.
// `accessGroup` is the AccessGroup claim when it is text. The Worker reads the same claim (src/worker/access.ts). The
// UI uses it for a warning and for the statuses that it offers (status-access.ts), never for access: the Worker decides access
// on the server, and Core decides each write.
export function identityClaims(token: string): { userId: number; accountId: number; accessGroup?: string } | undefined {
  const claims = claimsOf(token);
  if (claims === undefined) return undefined;
  const userId = idClaim(claims, "UserId");
  const accountId = idClaim(claims, "MasterAccountId");
  if (userId === undefined || accountId === undefined) return undefined;
  const accessGroup = claims.AccessGroup ?? claims.accessGroup;
  return typeof accessGroup === "string" ? { userId, accountId, accessGroup } : { userId, accountId };
}

// The lifetime of an access token in Core: AccessTokenExpiryMinutes.
// SchemeServe.BaseApi/appsettings.base.json:47
const ACCESS_TOKEN_LIFETIME_MS = 15 * 60_000;

// The lifetime of a token, counted from the moment that the browser received it. Undefined when the token has no exp.
// With an iat or an nbf claim, the lifetime is exp minus that claim, so the browser clock has no effect.
// Core writes exp only (SchemeServe.BaseApi/Auth/Services/JwtTokenService.cs:320-326). The lifetime is then exp minus
// the browser time, and never more than the lifetime in Core's settings. So a slow browser clock cannot give a
// lifetime that is too long. A fast browser clock gives a shorter lifetime, and thus an earlier refresh.
export function tokenLifetimeMs(token: string, receivedAt: number): number | undefined {
  const { exp, iat, nbf } = claimsOf(token) ?? {};
  if (typeof exp !== "number") return undefined;
  const start = iat ?? nbf;
  if (typeof start === "number" && start < exp) return (exp - start) * 1000;
  return Math.min(exp * 1000 - receivedAt, ACCESS_TOKEN_LIFETIME_MS);
}

// The groups that may open Assist. The same list as ALLOWED_GROUPS in src/worker/access.ts, which decides on the
// server.
const ASSIST_GROUPS: readonly string[] = ["Administrators", "AdmSuperUsers"];

// True when the access group names a group that may open Assist. The same split as the Worker's access check in
// src/worker/access.ts.
export function hasAssistGroup(accessGroup: unknown): boolean {
  if (typeof accessGroup !== "string") return false;
  return accessGroup.split(/[,\s|]+/).some((group) => ASSIST_GROUPS.includes(group));
}

// True when the access group names AdmSuperUsers, with the split of the Worker's access check.
// SchemeServe gives every scheme setting except AddressLookup only to AdmSuperUsers (Task 10a).
export function isAdmSuperUser(accessGroup: string | undefined): boolean {
  return accessGroup !== undefined && accessGroup.split(/[,\s|]+/).includes("AdmSuperUsers");
}

// Only a FULL token gets the permissions of its access group. Core gives a GRACE token when the user has no
// two-factor method. That token can only log out and edit the user, so every other call gets 403.
// SchemeServe.Libs/SchemeServe.Core.Auth/Authentication/Jwt/JwtToken.cs:14-22
// SchemeServe.AuthApi/Services/JwtTokenServiceWithSitesApiAccess.cs:153-156
export function isFullToken(token: string): boolean {
  return claimsOf(token)?.TokenType === "FULL";
}
