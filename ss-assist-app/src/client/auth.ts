import { canSend } from "./allowlist";
import { ENVIRONMENTS, isEnvironmentName, type EnvironmentName } from "./environments";
import { openSession, type Session } from "./session";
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
  | "network"
  | "unexpected";

// An own-login session. It always has refresh.
export type OwnSession = Session & { refresh(used: string | undefined): Promise<boolean> };

export type SignInResult = { ok: true; session: OwnSession } | { ok: false; kind: SignInFailure };

type Tokens = { access: string; refresh: string; expiry: string | undefined };

type TokenAnswer =
  | { ok: true; tokens: Tokens; userId: number; accountId: number }
  | { ok: false; kind: "bad-credentials" | "extra-step" | "network" | "unexpected" };

// Core binds MasterAccountId with [Range(1, int.MaxValue)].
// SchemeServe.BaseApi/Auth/Models/UserCredentials.cs:11-12
const MAX_ACCOUNT_ID = 2147483647;

function defaultFetch(url: string, init: RequestInit): Promise<Response> {
  // Call fetch as a plain function. The browser refuses it with another receiver.
  return fetch(url, init);
}

function isAccountId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_ACCOUNT_ID;
}

// Read the claims of a token. The browser does not check the signature. Core checks it on each call.
function claimsOf(token: string): Record<string, unknown> | undefined {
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
function idClaim(claims: Record<string, unknown>, name: string): number | undefined {
  const value = claims[name];
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) return undefined;
  const id = Number(value);
  return isAccountId(id) ? id : undefined;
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
  const claims = claimsOf(access);
  const userId = claims && idClaim(claims, "UserId");
  const accountId = claims && idClaim(claims, "MasterAccountId");
  if (userId === undefined || accountId === undefined) return { ok: false, kind: "unexpected" };
  return {
    ok: true,
    tokens: { access, refresh, expiry: typeof expiry === "string" ? expiry : undefined },
    userId,
    accountId,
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
  return { ok: true, session: ownSession(send, environment, answer.tokens, answer.accountId, answer.userId) };
}

function ownSession(
  send: FetchLike,
  environment: EnvironmentName,
  first: Tokens,
  accountId: number,
  userId: number,
): OwnSession {
  const state = openSession({ mode: "own", environment, accountId, userId });
  const { base } = state.identity;
  // The tokens live only here. Nothing writes them to storage.
  let tokens: Tokens | undefined = first;
  let pending: Promise<boolean> | undefined;

  function signOut(): void {
    tokens = undefined;
    pending = undefined;
    state.end();
  }

  // Core reads the refresh token from the body and the access token from Authorization.
  // SchemeServe.AuthApi/Controllers/AuthorisationController.cs:164-183
  // SchemeServe.BaseApi/Auth/Models/RefreshTokenRequest.cs:5
  async function renew(held: Tokens): Promise<boolean> {
    const answer = await requestToken(send, `${base}/auth/refresh`, {
      headers: { ...JSON_HEADERS, authorization: `Bearer ${held.access}` },
      body: JSON.stringify({ RefreshToken: held.refresh }),
    });
    // The session ended or changed while the request was open. Drop the answer.
    if (tokens !== held) return false;
    if (!answer.ok || answer.userId !== userId || answer.accountId !== accountId) {
      signOut();
      return false;
    }
    tokens = answer.tokens;
    return true;
  }

  function refresh(used: string | undefined): Promise<boolean> {
    if (tokens === undefined) return Promise.resolve(false);
    // Another caller already got a newer token.
    if (used !== tokens.access) return Promise.resolve(true);
    if (pending === undefined) {
      const run = renew(tokens).finally(() => {
        if (pending === run) pending = undefined;
      });
      pending = run;
    }
    return pending;
  }

  const session: OwnSession = {
    identity: state.identity,
    current: state.current,
    assertCurrent: state.assertCurrent,
    refresh,
    signOut,
  };
  bindToken(session, () => tokens?.access);
  return session;
}
