import { openSession, type Session, type SessionMode } from "../src/client/session";
import { bindToken } from "../src/client/token-access";

// A session with a made-up token, for a test in src/ui. A file in src/ui cannot import the token access (token-access.test.ts).
export function boundSession(mode: SessionMode = "cookie", environment: "dev" | "live" = "dev"): Session {
  const state = openSession({ mode, environment, accountId: 7, userId: 42 });
  const session: Session = { ...state, signOut: () => state.end() };
  bindToken(session, () => "t-1");
  return session;
}
