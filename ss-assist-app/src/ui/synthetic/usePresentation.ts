import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { Presentation } from "../../domain/synthetic/document";
import type { MadeSet } from "../../domain/synthetic/make-sets";
import type { WritingStyle } from "../../domain/synthetic/presentation";
import { submissionPlan } from "../../domain/synthetic/submission-items";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../usage/useJobs";
import { pageWork } from "./page-work";
import { stoppedSections, waitingSection, writePresentation, type SectionProgress } from "./presentation-run";
import type { GeneratorState } from "./useGenerator";

// The presentations of the answer sets of the open scheme (slice 13 Task 38). Each one belongs to its set, and it goes when
// the set goes. It stays in React state. Nothing goes to SchemeServe or to browser storage.

export type PresentationRun = {
  status: "working" | "stopped" | "done" | "failed";
  document: Omit<Presentation, "sections"> & { sections: readonly SectionProgress[] };
  startedAt: number;
};

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  generator: GeneratorState;
  schemeId: number | undefined;
};

type Work = { set: MadeSet; control: AbortController; job: JobContext };

export function usePresentation({ session, fetch, onSessionEnded, generator, schemeId }: Options) {
  const [runs, setRuns] = useState<ReadonlyMap<MadeSet, PresentationRun>>(() => new Map());
  const jobs = useJobs("synthetic", session, fetch);
  // One presentation at a time, so that the calls of two sets do not add up.
  const work = useRef<Work | null>(null);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  const change = useCallback((set: MadeSet, next: (run: PresentationRun) => PresentationRun) => {
    setRuns((old) => (old.has(set) ? new Map(old).set(set, next(old.get(set)!)) : old));
  }, []);

  const finish = useCallback(
    (own: Work, outcome: "confirmed" | "not-confirmed" | "failed" | "abandoned") => {
      if (work.current === own) work.current = null;
      own.control.abort();
      jobs.end(own.job, outcome);
    },
    [jobs],
  );

  const made = generator.status === "ready" ? generator.run : null;
  const sets = made?.sets;
  useEffect(() => {
    const isHere = (set: MadeSet) => sets?.includes(set) ?? false;
    if (work.current !== null && !isHere(work.current.set)) finish(work.current, "abandoned");
    setRuns((old) => ([...old.keys()].every(isHere) ? old : new Map([...old].filter(([set]) => isHere(set)))));
  }, [sets, finish]);
  useEffect(
    () => () => {
      if (work.current !== null) finish(work.current, "abandoned");
    },
    [finish],
  );

  const data = generator.status === "ready" ? generator.data : undefined;
  const request = made?.request;
  const write = useCallback(
    (set: MadeSet, style: WritingStyle) => {
      if (work.current !== null || data === undefined || request === undefined || schemeId === undefined) return;
      const plan = submissionPlan(data, set, request);
      const own: Work = { set, control: new AbortController(), job: jobs.open() };
      work.current = own;
      const document = { schemeId, setNumber: set.number, style, created: pageWork.date(), sections: plan.sections.map(waitingSection), typed: plan.typed, withheld: plan.withheld.length };
      setRuns((old) => new Map(old).set(set, { status: "working", document, startedAt: Date.now() }));
      const isCurrent = () => work.current === own && session.current() === session.identity;
      const show = (sections: readonly SectionProgress[], status: PresentationRun["status"]) => change(set, (run) => ({ ...run, status, document: { ...run.document, sections } }));
      writePresentation({
        send: jobs.send(own.job),
        signal: own.control.signal,
        current: isCurrent,
        plan,
        style,
        onProgress: (sections) => show(sections, "working"),
        onSessionEnded: () => ended.current(),
      })
        .then((sections) => {
          if (!isCurrent()) return;
          const hasText = plan.sections.length === 0 || sections.some(({ blocks }) => blocks !== null);
          show(sections, hasText ? "done" : "failed");
          finish(own, hasText ? "confirmed" : "failed");
        })
        .catch(() => {
          if (!isCurrent()) return;
          change(set, (run) => ({ ...run, status: "failed", document: { ...run.document, sections: stoppedSections(run.document.sections) } }));
          finish(own, "failed");
        });
    },
    [data, request, schemeId, session, jobs, change, finish],
  );

  // Stop the calls. The sections that are done stay.
  const stop = useCallback(() => {
    const own = work.current;
    if (own === null) return;
    finish(own, "not-confirmed");
    change(own.set, (run) => ({ ...run, status: "stopped", document: { ...run.document, sections: stoppedSections(run.document.sections) } }));
  }, [change, finish]);

  return { runs, isWorking: [...runs.values()].some(({ status }) => status === "working"), write, stop };
}

export type Presentations = ReturnType<typeof usePresentation>;
