import { useEffect, useMemo } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { Workflow } from "../../domain/usage/event";
import { createJobs, type Jobs } from "./job";

// The jobs of one workflow hook (slice 14 Task 12). When the page closes, each open job goes out as abandoned.
// A change of the session, and an unmount, forget the open jobs. Both occur after the identity changed, so a summary
// could then go out under another user.
export function useJobs(workflow: Workflow, session: Session, fetch: FetchLike): Jobs {
  const jobs = useMemo(() => createJobs(workflow, session, fetch), [workflow, session, fetch]);
  useEffect(() => {
    window.addEventListener("pagehide", jobs.leave);
    return () => {
      window.removeEventListener("pagehide", jobs.leave);
      jobs.forget();
    };
  }, [jobs]);
  return jobs;
}
