import { claimsOf, hasAssistGroup, identityClaims } from "./claims";
import { environmentFromHostname } from "./environments";
import { openSession, type CookieCheck, type Session } from "./session";
import { bindToken } from "./token-access";

// The UI shows this text when the API answers 401 in cookie mode.
export const SESSION_ENDED_MESSAGE = "Your SchemeServe session has ended. Sign in to SchemeServe, then reload Assist.";

// A cookie session has no refresh. Assist does not refresh the SchemeServe token.
// SchemeServe can set a new token in the cookie from another tab. Assist reads the cookie again at each check of the
// time left and on a 401. On a 401 with no new token, createApiClient ends the session and gives "session-ended".
export type CookieSession = Session & {
  refresh?: never;
  expiresAt(): number | undefined;
  readCookieAgain(used: string | undefined): boolean;
  checkCookie(): CookieCheck;
};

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

// A token from a later read of the cookie: the same checks as the first read, and also an exp claim in the future.
type CookieToken = { value: string; userId: number; accountId: number; accessGroup?: string; expiry: number };

function validCookieToken(cookie: string, now: number): CookieToken | undefined {
  const value = cookieToken(cookie);
  if (value === undefined) return undefined;
  const ids = identityClaims(value);
  if (ids === undefined) return undefined;
  const expiry = expiryOf(value);
  if (expiry === undefined || expiry <= now) return undefined;
  return { value, ...ids, expiry };
}

// True when the cookie has no ss_access entry at all. A SchemeServe sign-out removes the cookie.
function hasNoCookieEntry(cookie: string): boolean {
  return !cookie.split(";").some((part) => part.trim().startsWith(PREFIX));
}

// Open a session from the ss_access cookie. The environment comes from the hostname.
// Assist reads page.cookie again at each check and on a 401. Give a getter to read the live cookie.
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
    readCookieAgain(used) {
      const next = token === undefined ? undefined : validCookieToken(page.cookie, Date.now());
      if (next === undefined || !sameAccess(next) || next.value === used) {
        session.signOut();
        return false;
      }
      use(next);
      return true;
    },
    checkCookie() {
      if (token === undefined) return "ended";
      const cookie = page.cookie;
      // No ss_access entry: the user signed out of SchemeServe. End the session.
      if (hasNoCookieEntry(cookie)) {
        session.signOut();
        return "ended";
      }
      const next = validCookieToken(cookie, Date.now());
      // No valid token in the cookie: keep the token. Core decides on the next call, and a 401 reads the cookie again.
      if (next === undefined || next.value === token) return "kept";
      // Never change the user, the account, or the access group of a session.
      if (!sameAccess(next)) {
        session.signOut();
        return "ended";
      }
      use(next);
      return "changed";
    },
    signOut() {
      token = undefined;
      expiry = undefined;
      state.end();
    },
  };
  // The same user and account, and the same access group, which must name a group that may open Assist.
  // The Worker checked the access group of the first token. It does not see a token that Assist reads later.
  function sameAccess(next: CookieToken): boolean {
    const { identity } = state;
    return (
      next.userId === identity.userId &&
      next.accountId === identity.accountId &&
      next.accessGroup === identity.accessGroup &&
      hasAssistGroup(next.accessGroup)
    );
  }
  function use(next: CookieToken): void {
    token = next.value;
    expiry = next.expiry;
  }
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
  return openCookieSession({
    get cookie() {
      return document.cookie;
    },
    hostname: location.hostname,
  });
}
