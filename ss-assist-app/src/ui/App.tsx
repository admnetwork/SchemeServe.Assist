import { useCallback, useEffect, useRef, useState } from "react";
import { getAgent } from "../client/agents";
import { createApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import {
  CHECK_INTERVAL_MS,
  nextSessionCheck,
  openCookieSession,
  openCookieSessionFromPage,
  SESSION_ENDED_MESSAGE,
  sessionTime,
  sessionWarningText,
  timeLeftText,
  type CookieSessionFailure,
  type CookieSessionResult,
  type SessionTime,
} from "../client/cookie-session";
import { isEnvironmentName, type EnvironmentName } from "../client/environments";
import { StaleSessionError, type Session } from "../client/session";
import { CHAT_META_NAME, CHAT_META_ON } from "../domain/chat/flag";
import { loadClarity, pageClarityProjectId, startClarity, type ClarityLoader } from "./clarity";
import { DebugProvider, hasAssistGroup } from "./debug";
import { LoopWorkspace, type SessionHistory } from "./LoopWorkspace";
import { FileAccessProvider } from "./parts/file-access";
import { ReadOnlyProvider } from "./read-only";
import { SignIn } from "./SignIn";
import { ThemeProvider } from "./theme";
import { TopBar } from "./TopBar";
import { WorkingLine } from "./parts/WorkingLine";

const SESSION_ROUTE = "/apps/assist/api/session";

const TEXT = {
  noSession: "Sign in to SchemeServe first.",
  noAccess: "You do not have access to SchemeServe Assist.",
  checkFailed: "Assist could not check your access. Try again later.",
  ownEnded: "Your session has ended. Sign in again.",
  userFailed: "Assist could not read your SchemeServe user.",
  mismatch: "This address and the session environment do not match.",
} as const;

const COOKIE_FAILURE_TEXT: Record<CookieSessionFailure, string> = {
  "unknown-host": "This address is not a SchemeServe address.",
  "no-cookie": TEXT.noSession,
  "bad-token": "Your SchemeServe session is not valid. Sign in to SchemeServe again.",
};

type Page = { cookie: string; hostname: string };

export type AppProps = {
  // Tests give a fake. The page uses the browser fetch.
  fetch?: FetchLike;
  // Tests give the cookie and the hostname. The page reads document.cookie and location.hostname.
  page?: Page;
  // Tests give a fake. The page loads the Clarity package with a dynamic import, only when the page has an id.
  clarity?: ClarityLoader;
};

type View =
  | { kind: "checking" }
  | { kind: "message"; text: string }
  | { kind: "sign-in"; notice?: string }
  | { kind: "workspace"; session: Session };

// The user record values stay in React state only. Nothing writes them to storage.
type User = { status: "loading" } | { status: "ready"; name: string } | { status: "failed" };

type RouteAnswer =
  | { kind: "local" }
  | { kind: "cookie"; environment: EnvironmentName; debug: boolean }
  | { kind: "message"; text: string };

function browserFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}

// Ask the Worker which sign-in mode applies. The request goes to the same origin, with the cookie.
async function askWorker(send: FetchLike): Promise<RouteAnswer> {
  let response: Response;
  try {
    response = await send(SESSION_ROUTE, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
  } catch {
    return { kind: "message", text: TEXT.checkFailed };
  }
  if (response.status === 401) return { kind: "message", text: TEXT.noSession };
  if (response.status === 403) return { kind: "message", text: TEXT.noAccess };
  if (response.status !== 200) return { kind: "message", text: TEXT.checkFailed };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: "message", text: TEXT.checkFailed };
  }
  if (body === null || typeof body !== "object") return { kind: "message", text: TEXT.checkFailed };
  const record = body as Record<string, unknown>;
  if (record.mode === "local") return { kind: "local" };
  if (isEnvironmentName(record.environment)) {
    return { kind: "cookie", environment: record.environment, debug: hasAssistGroup(record.accessGroup) };
  }
  return { kind: "message", text: TEXT.checkFailed };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// "Firstname Surname", else "Username". Core may send camelCase or PascalCase.
// SchemeServe.UsersApi/Controllers/UsersController.cs:130-139
export function displayName(record: unknown): string | undefined {
  if (record === null || typeof record !== "object") return undefined;
  const fields = record as Record<string, unknown>;
  const full = [text(fields.firstname ?? fields.Firstname), text(fields.surname ?? fields.Surname)]
    .filter(Boolean)
    .join(" ");
  if (full) return full;
  return text(fields.username ?? fields.Username) || undefined;
}

// The time left of a cookie session. Each check reads the cookie again first, so a new token from another
// SchemeServe tab gives its expiry at that check. The checks continue after the end, because a new token can come
// later. A token of another user or account ends the session. Own mode and a token with no valid exp claim give
// undefined.
function useSessionTime(session: Session | undefined, onEnded: (session: Session) => void): SessionTime | undefined {
  const [time, setTime] = useState<SessionTime | undefined>(undefined);
  useEffect(() => {
    if (!session?.expiresAt) {
      setTime(undefined);
      return;
    }
    const expiresAt = () => session.expiresAt?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (session.checkCookie?.() === "ended") return onEnded(session);
      const now = Date.now();
      setTime(sessionTime(expiresAt(), now));
      timer = setTimeout(check, nextSessionCheck(expiresAt(), now) ?? CHECK_INTERVAL_MS);
    };
    check();
    return () => clearTimeout(timer);
  }, [session, onEnded]);
  return time;
}

// True when the page has the chat flag. The flag does not change during the life of the page.
function pageHasChat(): boolean {
  return document.querySelector(`meta[name="${CHAT_META_NAME}"]`)?.getAttribute("content") === CHAT_META_ON;
}

export function App({ fetch, page, clarity }: AppProps = {}) {
  const send = fetch ?? browserFetch;
  const [chat] = useState(pageHasChat);
  const [view, setView] = useState<View>({ kind: "checking" });
  const [user, setUser] = useState<User>({ status: "loading" });
  const [accountName, setAccountName] = useState<string | undefined>(undefined);
  // The proposals in the loop of this session, for History. A sign-out or an ended session empties it,
  // so that the first render of the next session does not show the proposals of the earlier session.
  const [history, setHistory] = useState<SessionHistory | undefined>(undefined);
  const [home, setHome] = useState<{ go: () => void; off?: string } | undefined>(undefined);
  // The Debug switch shows in local dev mode and for a session of Administrators or AdmSuperUsers.
  // Own login opens only in local dev mode, so the Worker's answer decides for both sign-in modes.
  const [debugAvailable, setDebugAvailable] = useState(false);

  // Start: ask the Worker, then show the sign-in panel or open the cookie session.
  useEffect(() => {
    let active = true;
    askWorker(send).then((answer) => {
      if (!active) return;
      if (answer.kind === "message") return setView(answer);
      if (answer.kind === "local") {
        setDebugAvailable(true);
        return setView({ kind: "sign-in" });
      }
      const result: CookieSessionResult = page ? openCookieSession(page) : openCookieSessionFromPage();
      if (!result.ok) return setView({ kind: "message", text: COOKIE_FAILURE_TEXT[result.kind] });
      // The Worker and the page read the same hostname. A difference means that something is wrong.
      if (result.session.identity.environment !== answer.environment) {
        result.session.signOut();
        return setView({ kind: "message", text: TEXT.mismatch });
      }
      setDebugAvailable(answer.debug);
      setView({ kind: "workspace", session: result.session });
    });
    return () => {
      active = false;
    };
    // Run once on start. The fetch and the page do not change during the life of the page.
  }, []);

  const sessionEnded = useCallback((session: Session) => {
    session.signOut();
    setHistory(undefined);
    setView(
      session.identity.mode === "own"
        ? { kind: "sign-in", notice: TEXT.ownEnded }
        : { kind: "message", text: SESSION_ENDED_MESSAGE },
    );
  }, []);

  const session = view.kind === "workspace" ? view.session : undefined;
  const time = useSessionTime(session, sessionEnded);

  // Clarity starts only when a session opens, so only after the access check passes. startClarity also checks the
  // group of the session and does nothing with no id.
  useEffect(() => {
    if (!session) return;
    // Tests give the page. The page reads location.
    const where = page ? { hostname: page.hostname, origin: `https://${page.hostname}` } : window.location;
    void startClarity(pageClarityProjectId(), session.identity, { hostname: where.hostname, origin: where.origin }, clarity ?? loadClarity);
    // The loader and the page do not change during the life of the page.
  }, [session]);

  // After a session opens, read the user record for the name in the top bar.
  useEffect(() => {
    if (!session) return;
    let active = true;
    setUser({ status: "loading" });
    createApiClient(session, { fetch }).get("/users/self").then(
      (result) => {
        if (!active) return;
        if (result.ok) {
          const name = displayName(result.data);
          setUser(name ? { status: "ready", name } : { status: "failed" });
        } else if (result.kind === "session-ended" || result.kind === "signed-out") {
          sessionEnded(session);
        } else {
          setUser({ status: "failed" });
        }
      },
      (error: unknown) => {
        // A stale answer belongs to a session that is already gone. Drop it.
        if (!active || error instanceof StaleSessionError) return;
        setUser({ status: "failed" });
      },
    );
    return () => {
      active = false;
    };
  }, [session, fetch, sessionEnded]);

  // The name of the account for the top bar. In Core an account is an agent, so GET /agents/{id} gives it.
  // With no name the bar keeps the account id, so a failed read shows no error. The read of the user record above
  // handles the end of a session.
  useEffect(() => {
    setAccountName(undefined);
    if (!session) return;
    let active = true;
    getAgent(createApiClient(session, { fetch }), session.identity.accountId).then(
      (result) => {
        if (active && result.ok && result.data.name.trim() !== "") setAccountName(result.data.name.trim());
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [session, fetch]);

  // Work in progress asks first (slice 19 Task 24). The end of a session does not ask.
  const askLeave = useRef<((go: () => void) => void) | null>(null);
  const askSignOut = (current: Session) => (askLeave.current ? askLeave.current(() => signOut(current)) : signOut(current));

  function signOut(current: Session) {
    current.signOut();
    setUser({ status: "loading" });
    setHistory(undefined);
    setView({ kind: "sign-in" });
  }

  // One provider for every view, so the Debug state and the theme do not reset when the view changes.
  return (
    <ThemeProvider>
      <DebugProvider available={debugAvailable}>{renderView()}</DebugProvider>
    </ThemeProvider>
  );

  function renderView() {
    if (view.kind === "workspace") {
      const identity = view.session.identity;
      return (
        <ReadOnlyProvider readOnly={identity.readOnly}>
          <div className="app app--workspace">
            <TopBar
              home={home}
              identity={identity}
              userName={user.status === "ready" ? user.name : undefined}
              accountName={accountName}
              proposalCount={history?.items.length ?? 0}
              proposals={history?.items}
              currentProposal={history?.current}
              onSelectProposal={history?.select}
              onSignOut={identity.mode === "own" ? () => askSignOut(view.session) : undefined}
              timeLeft={time ? timeLeftText(time) : undefined}
            />
            {time?.warn && (
              <p className="error workspace-alert" role="alert">
                {sessionWarningText(time)}
              </p>
            )}
            {user.status === "failed" && (
              <p className="error workspace-alert" role="alert">
                {TEXT.userFailed}
              </p>
            )}
            {/* A new session gets a new loop, so no message or proposal of an earlier session stays. */}
            <FileAccessProvider accessGroup={identity.accessGroup}>
              <LoopWorkspace
                key={identity.revision}
                session={view.session}
                fetch={send}
                onSessionEnded={() => sessionEnded(view.session)}
                askLeave={askLeave}
                onHistory={setHistory}
                onHome={setHome}
                chat={chat}
                userName={user.status === "ready" ? user.name : undefined}
              />
            </FileAccessProvider>
          </div>
        </ReadOnlyProvider>
      );
    }

    return (
      <div className="app">
        <TopBar />
        {view.kind === "sign-in" && (
          <SignIn
            fetch={fetch}
            notice={view.notice}
            onSignedIn={(signedIn) => setView({ kind: "workspace", session: signedIn })}
          />
        )}
        {view.kind === "message" && (
          <main className="message">
            <p className="card message__text" role="alert">
              {view.text}
            </p>
          </main>
        )}
        {view.kind === "checking" && (
          <main className="message">
            <WorkingLine text="Checking access" live={false} />
          </main>
        )}
      </div>
    );
  }
}
