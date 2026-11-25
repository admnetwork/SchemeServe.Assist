import { identityClaims } from "./claims";
import { environmentFromHostname } from "./environments";
import { openSession, type Session } from "./session";
import { bindToken } from "./token-access";

// The UI shows this text when the API answers 401 in cookie mode.
export const SESSION_ENDED_MESSAGE = "Your SchemeServe session has ended. Sign in to SchemeServe again.";

// A cookie session has no refresh. Assist does not refresh the SchemeServe token.
// On a 401, createApiClient ends the session and gives the kind "session-ended".
export type CookieSession = Session & { refresh?: never };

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

  const state = openSession({ mode: "cookie", environment, accountId: ids.accountId, userId: ids.userId });
  // The token lives only here and in the token-access binding. Nothing writes it to storage.
  let token: string | undefined = value;
  const session: CookieSession = {
    identity: state.identity,
    current: state.current,
    assertCurrent: state.assertCurrent,
    signOut() {
      token = undefined;
      state.end();
    },
  };
  bindToken(session, () => token);
  return { ok: true, session };
}

// Read the cookie and the hostname of the current page.
export function openCookieSessionFromPage(): CookieSessionResult {
  return openCookieSession({ cookie: document.cookie, hostname: location.hostname });
}
