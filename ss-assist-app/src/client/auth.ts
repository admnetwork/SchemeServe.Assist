import { canSend } from "./allowlist";
import { identityClaims, isAccountId, isFullToken, tokenLifetimeMs } from "./claims";
import { ENVIRONMENTS, isEnvironmentName, type EnvironmentName } from "./environments";
import { openSession, type Session } from "./session";
import { loggedFetch } from "./session-log";
import { bindToken } from "./token-access";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type SignInInput = {
  environment: EnvironmentName;
  username: string;
  password: string;
  accountId: number;
};

export type SignInFailure =
  | "invalid-account-id"
  | "unknown-environment"
  | "bad-credentials"
  | "extra-step"
  | "limited-token"
  | "network"
  | "unexpected";

// An own-login session. It always has refresh.
export type OwnSession = Session & { refresh(used: string | undefined): Promise<boolean> };

export type SignInResult = { ok: true; session: OwnSession } | { ok: false; kind: SignInFailure };

// receivedAt is the browser time when the token arrived. lifetimeMs counts from it (tokenLifetimeMs in claims.ts).
type Tokens = { access: string; refresh: string; expiry: string | undefined; receivedAt: number; lifetimeMs: number | undefined };

// "failed": no answer that Assist can use, such as a network failure or a status 500. "ended": the session is over.
type Renewal = "renewed" | "failed" | "ended";

// An early refresh never replaces a token that is younger than this. A browser clock that is hours fast gives a lifetime
// of 0 or less, and each write would then refresh.
const EARLY_REFRESH_MIN_AGE_MS = 60_000;

// The time limit of an early refresh. The write waits for it, and the current token must stay valid for the write.
const EARLY_REFRESH_TIMEOUT_MS = 30_000;

type TokenAnswer =
  | { ok: true; tokens: Tokens; userId: number; accountId: number; accessGroup?: string }
  | { ok: false; kind: "bad-credentials" | "extra-step" | "limited-token" | "network" | "unexpected" };

function defaultFetch(url: string, init: RequestInit): Promise<Response> {
  // Call fetch as a plain function. The browser refuses it with another receiver.
  return fetch(url, init);
}

function field(body: Record<string, unknown>, camel: string, pascal: string): unknown {
  return body[camel] ?? body[pascal];
}

// Send one request to /auth/token or /auth/refresh and read the token answer.
// Core answers 200 with {Expiry, AccessToken, RefreshToken}, or 401.
// SchemeServe.AuthApi/Controllers/AuthorisationController.cs:210-239
// SchemeServe.BaseApi/Auth/Models/JwtTokenResponse.cs:10-17
async function requestToken(send: FetchLike, url: string, init: RequestInit): Promise<TokenAnswer> {
  let response: Response;
  try {
    response = await send(url, { ...init, method: "POST", redirect: "error", cache: "no-store" });
  } catch {
    return { ok: false, kind: "network" };
  }
  if (response.status === 401) return { ok: false, kind: "bad-credentials" };
  if (response.status !== 200) return { ok: false, kind: "unexpected" };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, kind: "unexpected" };
  }
  if (body === null || typeof body !== "object") return { ok: false, kind: "unexpected" };
  const record = body as Record<string, unknown>;
  // Newtonsoft in ASP.NET Core writes camelCase by default. Accept PascalCase as well.
  const access = field(record, "accessToken", "AccessToken");
  const refresh = field(record, "refreshToken", "RefreshToken");
  const expiry = field(record, "expiry", "Expiry");
  // No access token means that the account needs a further step, such as 2FA or a PIN.
  if (typeof access !== "string" || access === "") return { ok: false, kind: "extra-step" };
  if (typeof refresh !== "string" || refresh === "") return { ok: false, kind: "unexpected" };
  const ids = identityClaims(access);
  if (ids === undefined) return { ok: false, kind: "unexpected" };
  if (!isFullToken(access)) return { ok: false, kind: "limited-token" };
  const receivedAt = Date.now();
  return {
    ok: true,
    tokens: { access, refresh, expiry: typeof expiry === "string" ? expiry : undefined, receivedAt, lifetimeMs: tokenLifetimeMs(access, receivedAt) },
    userId: ids.userId,
    accountId: ids.accountId,
    accessGroup: ids.accessGroup,
  };
}

const JSON_HEADERS = { "content-type": "application/json", accept: "application/json" };

export async function signIn(input: SignInInput, options: { fetch?: FetchLike } = {}): Promise<SignInResult> {
  const send = options.fetch ?? defaultFetch;
  const { environment, accountId } = input;
  if (!isEnvironmentName(environment)) return { ok: false, kind: "unknown-environment" };
  if (!isAccountId(accountId)) return { ok: false, kind: "invalid-account-id" };
  const base = ENVIRONMENTS[environment].base;
  // The auth routes are the only POSTs that a live session may send.
  if (!canSend({ base, environment, readOnly: true }, "POST", "/auth/token")) {
    return { ok: false, kind: "unexpected" };
  }

  // The body names match Core's UserCredentials model.
  // SchemeServe.AuthApi/Controllers/AuthorisationController.cs:64-67
  // SchemeServe.BaseApi/Auth/Models/UserCredentials.cs:11-18
  // The password goes only into this request body. No closure keeps the input.
  const answer = await requestToken(send, `${base}/auth/token`, {
    headers: JSON_HEADERS,
    body: JSON.stringify({ MasterAccountId: accountId, Username: input.username, Password: input.password }),
  });
  if (!answer.ok) return answer;
  if (answer.accountId !== accountId) return { ok: false, kind: "unexpected" };
  return { ok: true, session: ownSession(send, environment, answer.tokens, answer.accountId, answer.userId, answer.accessGroup) };
}

function ownSession(
  send: FetchLike,
  environment: EnvironmentName,
  first: Tokens,
  accountId: number,
  userId: number,
  accessGroup: string | undefined,
): OwnSession {
  const state = openSession({ mode: "own", environment, accountId, userId, accessGroup });
  const { base } = state.identity;
  // The tokens live only here. Nothing writes them to storage.
  let tokens: Tokens | undefined = first;
  let pending: Promise<Renewal> | undefined;

  function signOut(): void {
    tokens = undefined;
    pending = undefined;
    state.end();
  }

  // Core reads the refresh token from the body and the access token from Authorization.
  // SchemeServe.AuthApi/Controllers/AuthorisationController.cs:164-183
  // SchemeServe.BaseApi/Auth/Models/RefreshTokenRequest.cs:5
  async function renew(held: Tokens, signal?: AbortSignal): Promise<Renewal> {
    const answer = await requestToken(loggedFetch(session, send), `${base}/auth/refresh`, {
      headers: { ...JSON_HEADERS, authorization: `Bearer ${held.access}` },
      body: JSON.stringify({ RefreshToken: held.refresh }),
      ...(signal ? { signal } : {}),
    });
    // The session ended or changed while the request was open. Drop the answer.
    if (tokens !== held) return "ended";
    // The caller decides what a failure means, because the token of an early refresh is still valid.
    if (!answer.ok && (answer.kind === "network" || answer.kind === "unexpected")) return "failed";
    if (!answer.ok || answer.userId !== userId || answer.accountId !== accountId) {
      signOut();
      return "ended";
    }
    tokens = answer.tokens;
    return "renewed";
  }

  // All callers share one open refresh, so that calls at the same time send one request and get the same new token.
  // Core takes a refresh token more than one time until it expires, so a refresh whose answer was lost can go again.
  // SchemeServe.BaseApi/Auth/DAL/RefreshTokenData.cs:31-61
  function share(held: Tokens, signal?: () => AbortSignal): Promise<Renewal> {
    if (pending === undefined) {
      const run = renew(held, signal?.()).finally(() => {
        if (pending === run) pending = undefined;
      });
      pending = run;
    }
    return pending;
  }

  async function refresh(used: string | undefined): Promise<boolean> {
    const held = tokens;
    if (held === undefined) return false;
    // Another caller already got a newer token.
    if (used !== held.access) return true;
    const outcome = await share(held);
    // SchemeServe refused the token that the session holds, so the session cannot continue without a new one.
    if (outcome === "failed" && tokens === held) signOut();
    return outcome === "renewed";
  }

  // A failure keeps the session, because the current token is still valid. A refused refresh ends it in renew.
  function refreshEarly(neededMs: number): Promise<void> | undefined {
    const held = tokens;
    if (held?.lifetimeMs === undefined) return undefined;
    if (Date.now() - held.receivedAt < Math.max(held.lifetimeMs - neededMs, EARLY_REFRESH_MIN_AGE_MS)) return undefined;
    return share(held, () => AbortSignal.timeout(EARLY_REFRESH_TIMEOUT_MS)).then(() => undefined);
  }

  const session: OwnSession = {
    identity: state.identity,
    current: state.current,
    assertCurrent: state.assertCurrent,
    refresh,
    refreshEarly,
    signOut,
  };
  bindToken(session, () => tokens?.access);
  return session;
}
