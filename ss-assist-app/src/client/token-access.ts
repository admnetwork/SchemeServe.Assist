import type { Session } from "./session";

// The only way to read the access token of a session. auth.ts and api.ts use it.
// UI code must not import this module. A test in token-access.test.ts checks this.
// A WeakMap keeps the token reader off the session object, so keys and JSON cannot show it.
const readers = new WeakMap<Session, () => string | undefined>();

export function bindToken(session: Session, read: () => string | undefined): void {
  readers.set(session, read);
}

export function tokenOf(session: Session): string | undefined {
  return readers.get(session)?.();
}
