import type { FetchLike } from "../src/client/auth";
import type { Session } from "../src/client/session";
import { buildIds } from "../src/domain/build/built-bundle";
import type { BuildHandOver } from "../src/ui/build/BuildPanel";
import { createJobs } from "../src/jobs/usage/job";

// The usage jobs of a build panel whose test does not look at them. A session that ended gives no summary, so send gets
// the calls of the build only (slice 14 Task 13).
export function buildJobs(send: FetchLike) {
  return createJobs("build", { identity: {}, current: () => undefined } as unknown as Session, send);
}

// The model calls of a build panel that must make none (slice 11 Task 22).
export const NO_CALLS = {
  jobs: buildJobs(() => Promise.reject(new Error("The test expects no call."))),
  onSessionEnded: () => {},
};

// The hand-over of a build panel that no test of it uses (slice 11 Task 15).
export function noHandOver(): BuildHandOver {
  return { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} };
}
