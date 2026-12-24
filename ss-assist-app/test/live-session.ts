import { signIn } from "../src/client/auth";
import { openCookieSession } from "../src/client/cookie-session";
import type { Session } from "../src/client/session";
import { fakeAccessToken, fakeFetch, tokenResponse } from "./fake-fetch";

// The two sessions on live (slice 13 spec, "Writes on live"). A cookie session can write. The own login is read-only.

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
