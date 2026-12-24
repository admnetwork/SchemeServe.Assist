import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { JobOutcome } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import type { Jobs } from "../usage/job";
import { specKind } from "./spec-read";

// The usage job of a specification build (slice 14 Task 13). It opens at the drop of the file, so that the conversion of
// a DOCX is in it. It has the plan, each section, and each retry. It ends when a new file replaces the build or the panel
// closes. A build that the person gave to the import panel or to a file ends as confirmed. A build with no call sends no
// summary. The job holds the kind and the sizes of the file only, never its name or its text.
// With no jobs, such as in a test of the panel, each send is the send of the panel.

export type SpecDrop = {
  send: FetchLike;
  // Assist read the file, so its job replaces the job of the build before it.
  accepted: (characters: number) => void;
  // Assist did not use the file. The build before it keeps its job.
  refused: (outcome: JobOutcome) => void;
};

export function useBuildJob(jobs: Jobs | undefined, send: FetchLike) {
  const [job, setJob] = useState<JobContext>();
  const current = useRef<JobContext | undefined>(undefined);
  // True when the last call of the build failed.
  const failed = useRef(false);
  const open = useRef(false);

  // End the job of the build in the panel.
  const close = useCallback(() => {
    if (current.current) jobs?.endIfCalled(current.current, failed.current ? "failed" : "not-confirmed");
    current.current = undefined;
    failed.current = false;
  }, [jobs]);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      close();
    };
  }, [close]);

  const drop = useCallback(
    (file: File): SpecDrop => {
      if (jobs === undefined) return { send, accepted: () => {}, refused: () => {} };
      const kind = specKind(file.name);
      const next = jobs.open({ ...(kind === null ? {} : { browserInputKind: kind }), browserInputBytes: file.size, browserInputFiles: 1 });
      const refused = (outcome: JobOutcome) => jobs.endIfCalled(next, outcome);
      return {
        send: jobs.send(next),
        refused,
        accepted: (characters) => {
          jobs.update({ ...next, browserInputChars: characters });
          if (!open.current) return refused("not-confirmed");
          close();
          current.current = next;
          setJob(next);
        },
      };
    },
    [jobs, send, close],
  );

  return {
    drop,
    close,
    // The send of the calls of the build. A run keeps the send of its start.
    send: useMemo(() => jobs?.send(job) ?? send, [jobs, job, send]),
    onCall: useCallback((callFailed: boolean) => void (failed.current = callFailed), []),
    // The person gave the build to the import panel, or downloaded it.
    handedOver: useCallback(() => jobs?.made(current.current), [jobs]),
  };
}
