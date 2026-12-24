import type { Session } from "./session";

// A count of the writes of a session. It changes when a write starts and when it ends. A read that the chat keeps is good
// only while the count is the same (slice 13 Task 13). It covers each client of the session in this page only.
const counts = new WeakMap<Session, number>();

export function writeCount(session: Session): number {
  return counts.get(session) ?? 0;
}

export function countWrite(session: Session): void {
  counts.set(session, writeCount(session) + 1);
}
