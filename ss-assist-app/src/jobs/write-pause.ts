import { READ_PAUSE_MS } from "../client/retry";

// The wait from the last create of the run before the next create (Nic, 2026-11-30: keep 1 second). The read queue
// waits the same time after each read, the pace with which the experiment read 1,555 rules on dev with no 429
// (retry.ts). A write is never sent again, so the wait is the only guard against a 429 on a long run.
export const WRITE_PAUSE_MS = READ_PAUSE_MS;
