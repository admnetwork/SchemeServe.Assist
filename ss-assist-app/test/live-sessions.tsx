import { fireEvent, render, screen } from "@testing-library/react";
import { signIn, type FetchLike } from "../src/client/auth";
import { openCookieSession } from "../src/client/cookie-session";
import type { Session } from "../src/client/session";
import { App } from "../src/ui/App";
import { fakeAccessToken, fakeFetch, json, tokenResponse } from "./fake-fetch";

// The two sessions on live (slice 13 spec, "Writes on live"): a cookie session can write, and the own login cannot.
// The SchemeServe double of a test answers for dev. This page sends each call to live, and the double gets it with the
// base of dev, so one double serves both environments. Every value is made up.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";

export type LiveSession = "cookie" | "own";

// Shows the app with the session, and waits for the name of the user. It gives the URL of each SchemeServe call.
export async function startOnLive(mode: LiveSession, api: { fetch: FetchLike }): Promise<string[]> {
  const urls: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    if (url === SESSION_URL) return json(200, mode === "own" ? { mode: "local" } : { environment: "live", accessGroup: "Administrators", userId: 42 });
    if (url.startsWith("/")) return api.fetch(url, init);
    urls.push(url);
    if (!url.startsWith(`${LIVE}/`)) throw new Error("The page sent a call to a base that is not live.");
    if (url === `${LIVE}/auth/token`) return tokenResponse(fakeAccessToken({ UserId: "42" }));
    return api.fetch(`${DEV}${url.slice(LIVE.length)}`, init);
  };
  if (mode === "cookie") {
    render(<App fetch={fetch} page={{ cookie: `ss_access=${fakeAccessToken({ UserId: "42" })}`, hostname: "acme.schemeserve.com" }} />);
  } else {
    render(<App fetch={fetch} page={{ cookie: "", hostname: "localhost" }} />);
    await screen.findByRole("heading", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("User name"), { target: { value: "test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic" } });
    fireEvent.change(screen.getByLabelText("Account id"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("radio", { name: "LIVE" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in to live" }));
  }
  await screen.findByText("Test Person");
  return urls;
}

// The session alone, for a test of a hook or of LoopWorkspace that does not need the whole app.
export function cookieLiveSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

export async function ownLiveSession(): Promise<Session> {
  const signedIn = await signIn({ environment: "live", username: "test", password: "synthetic", accountId: 7 }, { fetch: fakeFetch(() => tokenResponse()).fetch });
  if (!signedIn.ok) throw new Error("no session");
  return signedIn.session;
}
