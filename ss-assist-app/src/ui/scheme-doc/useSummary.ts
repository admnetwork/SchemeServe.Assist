import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { buildSummary, summaryInput, summaryUnits, unitsCover } from "../../domain/scheme-doc/summary";
import type { Fact } from "../../domain/scheme-doc/types";
import type { JobOutcome } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../usage/useJobs";
import { runSummaryUnits, stoppedUnits, waitingUnit, type UnitProgress } from "./summary-run";

// The summary of the document that shows (slice 13 Task 33). The press of the person starts the calls, and nothing else does. The
// summary and the edits stay in React state. They go when the document goes, or when the panel closes.

type Run = { facts: readonly Fact[]; status: "working" | "stopped" | "done"; units: readonly UnitProgress[]; edits: ReadonlyMap<string, string>; startedAt: number };
type Work = { control: AbortController; job: JobContext };
// facts is undefined while no document shows. A new read gives a new list.
type Options = { session: Session; fetch: FetchLike; onSessionEnded: () => void; facts?: readonly Fact[] };

export function useSummary({ session, fetch, onSessionEnded, facts }: Options) {
  const jobs = useJobs("specification", session, fetch);
  const [last, setRun] = useState<Run | null>(null);
  const work = useRef<Work | null>(null);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  // A run of an earlier document never shows.
  const run = last !== null && last.facts === facts ? last : null;
  const input = useMemo(() => (facts === undefined ? undefined : summaryInput(facts)), [facts]);
  const units = useMemo(() => (input === undefined ? [] : summaryUnits(input.items)), [input]);
  const { units: progress, edits, status } = run ?? {};
  const summary = useMemo(
    () => (input === undefined || progress === undefined || status === "working" ? undefined : buildSummary(input, progress, edits)),
    [input, progress, edits, status],
  );

  const finish = useCallback(
    (own: Work, outcome: JobOutcome) => {
      if (work.current === own) work.current = null;
      own.control.abort();
      jobs.end(own.job, outcome);
    },
    [jobs],
  );
  // The document goes away, or the panel closes.
  useEffect(
    () => () => {
      if (work.current !== null) finish(work.current, "abandoned");
    },
    [facts, finish],
  );

  // One press sends the units that have no answer.
  const write = useCallback(() => {
    if (facts === undefined || input === undefined || work.current !== null) return;
    if (!unitsCover(units, input.items)) throw new Error("The units do not hold each item.");
    const own: Work = { control: new AbortController(), job: jobs.open() };
    work.current = own;
    const isCurrent = () => work.current === own && session.current() === session.identity;
    const now = run?.units ?? units.map(waitingUnit);
    setRun({ facts, status: "working", units: now, edits: run?.edits ?? new Map(), startedAt: Date.now() });
    const show = (next: readonly UnitProgress[], state: Run["status"]) => setRun((old) => old && { ...old, units: next, status: state });
    runSummaryUnits({ send: jobs.send(own.job), signal: own.control.signal, current: isCurrent, units: now, onProgress: (next) => show(next, "working"), onSessionEnded: () => ended.current() })
      .then((next) => {
        if (!isCurrent()) return;
        show(next, "done");
        finish(own, next.some(({ state }) => state === "answered") ? "confirmed" : "failed");
      })
      .catch(() => {
        if (!isCurrent()) return;
        setRun((old) => old && { ...old, status: "stopped", units: stoppedUnits(old.units) });
        finish(own, "failed");
      });
  }, [facts, input, units, run, jobs, session, finish]);

  // Stop the calls. The answers that came stay.
  const stop = useCallback(() => {
    if (work.current === null) return;
    finish(work.current, "not-confirmed");
    setRun((old) => old && { ...old, status: "stopped", units: stoppedUnits(old.units) });
  }, [finish]);

  // The text of the person for a sentence. undefined gives the sentence of the model back.
  const edit = useCallback((key: string, text: string | undefined) => {
    setRun((old) => {
      if (old === null) return old;
      const next = new Map(old.edits);
      if (text === undefined) next.delete(key);
      else next.set(key, text);
      return { ...old, edits: next };
    });
  }, []);

  return { input, units, run, summary, progress: jobs.progress, write, stop, edit };
}
export type SummaryState = ReturnType<typeof useSummary>;
