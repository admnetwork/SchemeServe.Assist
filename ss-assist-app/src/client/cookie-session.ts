import { claimsOf, identityClaims } from "./claims";
import { environmentFromHostname } from "./environments";
import { openSession, type Session } from "./session";
import { bindToken } from "./token-access";

// The UI shows this text when the API answers 401 in cookie mode.
export const SESSION_ENDED_MESSAGE = "Your SchemeServe session has ended. Sign in to SchemeServe again.";

// A cookie session has no refresh. Assist does not refresh the SchemeServe token.
// On a 401, createApiClient ends the session and gives the kind "session-ended".
export type CookieSession = Session & { refresh?: never; expiresAt(): number | undefined };

export type CookieSessionFailure =
  // The hostname is not a SchemeServe host. Assist sends no API call.
  | "unknown-host"
  // No ss_access entry, two or more entries, or an empty value.
  | "no-cookie"
  // The token has no valid UserId or MasterAccountId claim.
  | "bad-token";

export type CookieSessionResult = { ok: true; session: CookieSession } | { ok: false; kind: CookieSessionFailure };

const PREFIX = "ss_access=";

// The same rule as cookieToken in src/worker/access.ts:
// - Split on ";" and trim each entry.
// - An entry that starts with "ss_access=" is an ss_access entry. "xss_access=" is not.
// - No entry, or two or more entries, gives no token. The page cannot know which entry is correct.
// - An empty value gives no token.
export function cookieToken(cookie: string): string | undefined {
  const entries = cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(PREFIX));
  if (entries.length !== 1) return undefined;
  const value = entries[0].slice(PREFIX.length);
  return value === "" ? undefined : value;
}

// Open a session from the ss_access cookie. The environment comes from the hostname.
// The browser only decodes the token to read the ids. It does not verify the signature.
// The Worker verifies the token before it serves the page, and Core verifies it on each call.
export function openCookieSession(page: { cookie: string; hostname: string }): CookieSessionResult {
  const environment = environmentFromHostname(page.hostname);
  if (environment === undefined) return { ok: false, kind: "unknown-host" };
  const value = cookieToken(page.cookie);
  if (value === undefined) return { ok: false, kind: "no-cookie" };
  const ids = identityClaims(value);
  if (ids === undefined) return { ok: false, kind: "bad-token" };

  const state = openSession({ mode: "cookie", environment, ...ids });
  // The token lives only here and in the token-access binding. Nothing writes it to storage.
  let token: string | undefined = value;
  // The one record of the expiry. A later read of the cookie can set a new token and expiry here.
  let expiry: number | undefined = expiryOf(value);
  const session: CookieSession = {
    identity: state.identity,
    current: state.current,
    assertCurrent: state.assertCurrent,
    expiresAt: () => expiry,
    signOut() {
      token = undefined;
      expiry = undefined;
      state.end();
    },
  };
  bindToken(session, () => token);
  return { ok: true, session };
}

// The exp claim of a token, in milliseconds since 1970. A missing exp, or an exp that is not a positive number,
// gives undefined. The browser does not verify the token, so this value is only for the time left and the warning.
export function expiryOf(token: string): number | undefined {
  const exp = claimsOf(token)?.exp;
  return typeof exp === "number" && Number.isFinite(exp) && exp > 0 ? exp * 1000 : undefined;
}

// Assist warns this long before the session ends.
export const WARN_BEFORE_MS = 5 * 60 * 1000;
// The UI checks the time left at this interval.
export const CHECK_INTERVAL_MS = 30 * 1000;

export type SessionTime = { minutes: number; warn: boolean };

// The time left in whole minutes, rounded up, and true when the warning applies. Undefined when no expiry is known.
export function sessionTime(expiresAt: number | undefined, now: number): SessionTime | undefined {
  if (expiresAt === undefined) return undefined;
  const left = expiresAt - now;
  return { minutes: left > 0 ? Math.ceil(left / 60000) : 0, warn: left <= WARN_BEFORE_MS };
}

// The time to the next check: the interval, or less when the warning time or the end comes first.
// Undefined when no expiry is known or the session time is at its end.
export function nextSessionCheck(expiresAt: number | undefined, now: number): number | undefined {
  if (expiresAt === undefined) return undefined;
  const left = expiresAt - now;
  if (left <= 0) return undefined;
  const toWarning = left - WARN_BEFORE_MS;
  return Math.min(CHECK_INTERVAL_MS, toWarning > 0 ? toWarning : left);
}

export function timeLeftText(time: SessionTime): string {
  return time.minutes > 0 ? `Session: ${time.minutes} min left` : "Session: ended";
}

export function sessionWarningText(time: SessionTime): string {
  if (time.minutes === 0) return SESSION_ENDED_MESSAGE;
  return `Your SchemeServe session ends in ${time.minutes} min. To keep the session, use SchemeServe in the other tab.`;
}

// Read the cookie and the hostname of the current page.
export function openCookieSessionFromPage(): CookieSessionResult {
  return openCookieSession({ cookie: document.cookie, hostname: location.hostname });
}
