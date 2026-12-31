import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { proveInSteps, type Presentation } from "../../domain/synthetic/document";
import type { MadeSet } from "../../domain/synthetic/make-sets";
import type { WritingStyle } from "../../domain/synthetic/presentation";
import { submissionPlan } from "../../domain/synthetic/submission-items";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../../jobs/usage/useJobs";
import { pageWork } from "./page-work";
import { stoppedSections, waitingSection, writePresentation, type SectionProgress } from "./presentation-run";
import type { GeneratorState } from "./useGenerator";

// The presentations of the answer sets of the open scheme (slice 13 Task 38). Each one belongs to its set, and it goes when
// the set goes. It stays in React state. Nothing goes to SchemeServe or to browser storage.

export type PresentationRun = {
  status: "working" | "stopped" | "done" | "failed";
  document: Omit<Presentation, "sections"> & { sections: readonly SectionProgress[] };
  startedAt: number;
  // The proof of the finished document. The page shows the result, and gives the downloads, after "done" only.
  proof: "working" | "done" | "failed";
};

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  generator: GeneratorState;
  schemeId: number | undefined;
};

type Work = { set: MadeSet; control: AbortController; job: JobContext; document: PresentationRun["document"] };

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

  // Show the end of a run, and prove its document in steps, so that a long one does not stop the page.
  const settle = useCallback(
    (set: MadeSet, status: PresentationRun["status"], document: PresentationRun["document"]) => {
      change(set, (run) => ({ ...run, status, document, proof: "working" }));
      const end = (proof: PresentationRun["proof"]) => change(set, (run) => (run.document === document ? { ...run, proof } : run));
      void proveInSteps(document, pageWork.pause).then(
        () => end("done"),
        () => end("failed"),
      );
    },
    [change],
  );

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
      const document = { schemeId, setNumber: set.number, style, created: pageWork.date(), sections: plan.sections.map(waitingSection), typed: plan.typed, withheld: plan.withheld.length };
      const own: Work = { set, control: new AbortController(), job: jobs.open(), document };
      work.current = own;
      setRuns((old) => new Map(old).set(set, { status: "working", document, startedAt: Date.now(), proof: "working" }));
      const isCurrent = () => work.current === own && session.current() === session.identity;
      const show = (sections: readonly SectionProgress[]) => {
        own.document = { ...own.document, sections };
        change(set, (run) => ({ ...run, document: own.document }));
      };
      writePresentation({
        send: jobs.send(own.job),
        signal: own.control.signal,
        current: isCurrent,
        plan,
        style,
        onProgress: show,
        onSessionEnded: () => ended.current(),
      })
        .then((sections) => {
          if (!isCurrent()) return;
          const hasText = plan.sections.length === 0 || sections.some(({ blocks }) => blocks !== null);
          settle(set, hasText ? "done" : "failed", { ...own.document, sections });
          finish(own, hasText ? "confirmed" : "failed");
        })
        .catch(() => {
          if (!isCurrent()) return;
          settle(set, "failed", { ...own.document, sections: stoppedSections(own.document.sections) });
          finish(own, "failed");
        });
    },
    [data, request, schemeId, session, jobs, change, settle, finish],
  );

  // Stop the calls. The sections that are done stay.
  const stop = useCallback(() => {
    const own = work.current;
    if (own === null) return;
    finish(own, "not-confirmed");
    settle(own.set, "stopped", { ...own.document, sections: stoppedSections(own.document.sections) });
  }, [settle, finish]);

  return { runs, progress: jobs.progress, isWorking: [...runs.values()].some(({ status }) => status === "working"), write, stop };
}

export type Presentations = ReturnType<typeof usePresentation>;
