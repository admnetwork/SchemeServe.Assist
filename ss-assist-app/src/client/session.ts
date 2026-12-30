import { ENVIRONMENTS, type EnvironmentName } from "./environments";

export type SessionMode = "own" | "cookie";

export type SessionIdentity = Readonly<{
  mode: SessionMode;
  environment: EnvironmentName;
  base: string;
  accountId: number;
  userId: number;
  revision: number;
  readOnly: boolean;
  // The AccessGroup claim of the token, when the token has one. For a warning (Task 10a), and for the statuses that the page
  // offers (slice 13 Task 17). Core stays the guard. sameIdentity does not
  // compare it, because the user and the account of a session do not change.
  accessGroup?: string;
}>;

// A session ended or changed before a result could reach the page.
export class StaleSessionError extends Error {
  constructor() {
    super("The session ended or changed.");
    this.name = "StaleSessionError";
  }
}

export type CookieCheck = "changed" | "kept" | "ended";

// What the API client needs from a session. Own mode (auth.ts) gives refresh.
// Cookie mode (cookie-session.ts) gives no refresh, so a 401 ends that session.
// The session object holds no token. Each mode binds its token with bindToken in token-access.ts.
export interface Session {
  readonly identity: SessionIdentity;
  current(): SessionIdentity | undefined;
  assertCurrent(identity: SessionIdentity): void;
  // Get a new access token. `used` is the token that got the 401.
  // Return true when a token newer than `used` is ready. Return false when the session ended.
  refresh?(used: string | undefined): Promise<boolean>;
  // Own mode only: get a new access token when the current one has less than `neededMs` left. Undefined when no refresh is
  // necessary. The session can be over after the promise ends, so the caller checks current() again.
  refreshEarly?(neededMs: number): Promise<void> | undefined;
  // Cookie mode only: the expiry of the token in milliseconds since 1970, or undefined when the token has no valid
  // exp claim or the session ended. Own mode does not give it.
  expiresAt?(): number | undefined;
  // Cookie mode only: read the cookie again after a 401. `used` is the token that got the 401. Return true when the
  // cookie holds a new valid token for the same user and account, and the session now uses it. Otherwise end the
  // session and return false.
  readCookieAgain?(used: string | undefined): boolean;
  // Cookie mode only: read the cookie again at a check of the time left. "changed": the session now uses a new valid
  // token for the same user and account. "kept": the session keeps its token. "ended": the cookie holds a valid token
  // of another user or account, so the session ended, or the session ended before.
  checkCookie?(): CookieCheck;
  signOut(): void;
}

// The identity part of a session, which own mode and cookie mode share.
export type SessionState = {
  readonly identity: SessionIdentity;
  current(): SessionIdentity | undefined;
  assertCurrent(identity: SessionIdentity): void;
  end(): void;
};

// One counter for the page, so a new session never takes the revision of an old one.
let lastRevision = 0;

export function sameIdentity(a: SessionIdentity, b: SessionIdentity): boolean {
  return (
    a.mode === b.mode &&
    a.environment === b.environment &&
    a.base === b.base &&
    a.accountId === b.accountId &&
    a.userId === b.userId &&
    a.revision === b.revision &&
    a.readOnly === b.readOnly
  );
}

// The one rule for writes on live: the own login never writes there. A cookie session has the rights of its user.
// Every other check reads readOnly (slice 13 spec, "Writes on live"). The sign-in panel uses this rule before a session exists.
export function isReadOnly(mode: SessionIdentity["mode"], environment: EnvironmentName): boolean {
  return mode === "own" && environment === "live";
}

export function openSession(fields: {
  mode: SessionMode;
  environment: EnvironmentName;
  accountId: number;
  userId: number;
  accessGroup?: string;
}): SessionState {
  const identity: SessionIdentity = Object.freeze({
    mode: fields.mode,
    environment: fields.environment,
    base: ENVIRONMENTS[fields.environment].base,
    accountId: fields.accountId,
    userId: fields.userId,
    revision: ++lastRevision,
    readOnly: isReadOnly(fields.mode, fields.environment),
    ...(fields.accessGroup === undefined ? {} : { accessGroup: fields.accessGroup }),
  });
  let current: SessionIdentity | undefined = identity;
  return {
    identity,
    current: () => current,
    assertCurrent(seen) {
      if (current === undefined || !sameIdentity(current, seen)) throw new StaleSessionError();
    },
    end() {
      current = undefined;
      lastRevision += 1;
    },
  };
}
