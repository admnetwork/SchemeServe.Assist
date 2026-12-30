import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, WRITE_TIMEOUT_MS } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { isServerFault, JOB_GROUP_SIZE, searchCoreRecords, searchUsage, type LogFailure, type LogGap, type LogResult, type UsageQuery } from "../../client/logs";
import { StaleSessionError, type Session } from "../../client/session";
import type { CoreRecord } from "../../domain/usage/core-record";
import type { UsageEvent } from "../../domain/usage/event";
import { usageReport, type UsageReport } from "../../domain/usage/report";
import { daysOfPeriod, MAX_PERIOD_DAYS, shiftDay } from "./usage-period";
import { NEEDS_SUPER_USER } from "./usage-text";

// The reads of the usage page (docs/specs/doing/slice-14-usage-cost-logging.md, The usage page). The rows stay in React
// state only. Each read is a search that writes nothing.

type FailureKind = LogFailure["kind"] | "unexpected";

const NOT_SENT = "Assist did not send the search, because of a fault in Assist.";
const SIGN_IN = "SchemeServe did not accept your sign-in. Sign in again, then do the search again.";

const FAILURE_TEXT: Readonly<Record<FailureKind, string>> = {
  network: "Assist could not connect to SchemeServe.",
  timeout: `SchemeServe did not answer in ${WRITE_TIMEOUT_MS / 1000} seconds. Try again later.`,
  "bad-json": "SchemeServe sent an answer that Assist cannot read.",
  http: "SchemeServe refused the search.",
  "bad-query": "The period, the site, or a job id is not valid, so Assist sent no search.",
  unauthorized: SIGN_IN,
  "unauthorized-after-send": SIGN_IN,
  "no-token": SIGN_IN,
  "signed-out": SIGN_IN,
  "session-ended": SIGN_IN,
  "unknown-base": NOT_SENT,
  "bad-path": NOT_SENT,
  "auth-route": NOT_SENT,
  "read-only": NOT_SENT,
  stopped: "The search stopped, because the session ended or changed.",
  unexpected: "Assist stopped because of an unexpected error.",
};

// A search of one site gives fewer rows. The Core search has no site.
const ONE_SITE = " You can also choose one site.";

type Failure = LogFailure | { ok: false; kind: "unexpected" };

function failureText(failure: Failure): string {
  if (failure.kind !== "http" || failure.status === undefined) return FAILURE_TEXT[failure.kind];
  if (isServerFault(failure)) return `SchemeServe could not complete the search (status ${failure.status}). This is a fault of SchemeServe, and not of your dates. Choose one site, or try again later.`;
  return failure.status === 403 ? `SchemeServe returned status 403. ${NEEDS_SUPER_USER}` : `SchemeServe returned status ${failure.status}.`;
}

// The Core records of the jobs that the page counted. countedJobIds names only the jobs whose read is complete.
// unmatched counts the rows of the complete reads that are not a record of a call. gaps holds the groups of jobs of the
// last count whose read is not complete.
export type CoreCount = {
  run: { status: "idle" } | { status: "reading"; done: number; total: number } | { status: "failed"; reason: string } | { status: "done" };
  countedJobIds: readonly string[];
  records: readonly CoreRecord[];
  unmatched: number;
  gaps: readonly LogGap[];
};

export type UsageReady = {
  status: "ready";
  query: UsageQuery;
  days: number;
  events: readonly UsageEvent[];
  unmatched: number;
  gaps: readonly LogGap[];
  // The ids of the listed jobs, each one time.
  jobIds: readonly string[];
  core: CoreCount;
};

export type UsageState =
  | { status: "idle" }
  | { status: "reading"; query: UsageQuery; done: number; total: number }
  | { status: "failed"; reason: string }
  | UsageReady;

const IDLE: UsageState = { status: "idle" };
const NOT_COUNTED: CoreCount = { run: { status: "idle" }, countedJobIds: [], records: [], unmatched: 0, gaps: [] };

// After this number of days in sequence with a server fault, the read stops.
const MOST_FAILED_DAYS = 3;

// The first and the last day of the records of each job.
function daysOfJobs(events: readonly UsageEvent[]): Map<string, { from: string; to: string }> {
  const days = new Map<string, { from: string; to: string }>();
  for (const { jobId, startedAt } of events) {
    if (jobId === undefined) continue;
    const id = jobId.toLowerCase();
    const day = startedAt.slice(0, 10);
    const known = days.get(id);
    days.set(id, known ? { from: day < known.from ? day : known.from, to: day > known.to ? day : known.to } : { from: day, to: day });
  }
  return days;
}

async function safeRead<T>(read: () => Promise<LogResult<T>>): Promise<LogResult<T> | { ok: false; kind: "unexpected" }> {
  try {
    return await read();
  } catch (error) {
    return { ok: false, kind: error instanceof StaleSessionError ? "stopped" : "unexpected" };
  }
}

type UsageReportOptions = { session: Session; fetch: FetchLike; onSessionEnded: () => void };

export type UsageReportView = {
  state: UsageState;
  // The report of the ready state. It has the Core figures of the counted jobs.
  report: UsageReport | undefined;
  search: (query: UsageQuery) => Promise<void>;
  countCore: () => Promise<void>;
};

export function useUsageReport({ session, fetch, onSessionEnded }: UsageReportOptions): UsageReportView {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The state names its session, so the rows of one session never show in another.
  const [held, setHeld] = useState<{ session: Session; state: UsageState }>({ session, state: IDLE });
  const heldRef = useRef(held);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;
  // Each new read takes a new number. A read with an older number stops and changes no state.
  const run = useRef(0);

  const state = held.session === session ? held.state : IDLE;
  const now = useCallback(() => (heldRef.current.session === session ? heldRef.current.state : IDLE), [session]);
  const change = useCallback(
    (next: UsageState) => {
      heldRef.current = { session, state: next };
      setHeld(heldRef.current);
    },
    [session],
  );

  // An unmount and a change of the session, such as a change of environment, stop the read.
  useEffect(
    () => () => {
      run.current += 1;
    },
    [session],
  );

  // Starts a read. isCurrent is false when another read started, or when the session ended.
  const begin = useCallback(() => {
    const id = ++run.current;
    const isLast = () => id === run.current;
    return { isLast, isCurrent: () => isLast() && session.current() === session.identity };
  }, [session]);

  const search = useCallback(
    async (query: UsageQuery) => {
      const before = now();
      // The same search is in progress. A second press sends no second call.
      if (before.status === "reading" && before.query.from === query.from && before.query.to === query.to && before.query.siteId === query.siteId) return;
      const { isLast, isCurrent } = begin();
      const days = daysOfPeriod(query);
      if (days.length === 0 || days.length > MAX_PERIOD_DAYS) return change({ status: "failed", reason: FAILURE_TEXT["bad-query"] });

      const events: UsageEvent[] = [];
      const gaps: LogGap[] = [];
      let unmatched = 0;
      // The days in sequence with a server fault, up to now.
      let failedDays = 0;
      // One search for each day, so that the page can show the progress. A day with a server fault is a gap, and the
      // other days still show.
      for (const [index, day] of days.entries()) {
        change({ status: "reading", query, done: index, total: days.length });
        const read = await safeRead(() => searchUsage(api, { ...query, from: day, to: day }, isCurrent));
        if (!isLast()) return;
        if (!read.ok) {
          if (read.kind === "session-ended" || read.kind === "signed-out") return ended.current();
          failedDays += 1;
          const nonePassed = failedDays === days.length;
          if (isServerFault(read) && failedDays < MOST_FAILED_DAYS && !nonePassed) {
            gaps.push({ from: day, to: day, reason: "not-read", received: 0, total: 0 });
            continue;
          }
          return change({ status: "failed", reason: `The read stopped at ${day}. ${failureText(read)}${read.kind === "timeout" && query.siteId === undefined ? ONE_SITE : ""}` });
        }
        failedDays = 0;
        for (const event of read.rows) events.push(event);
        gaps.push(...read.gaps);
        unmatched += read.unmatched;
      }
      const jobIds = [...new Set(events.flatMap((event) => event.jobId?.toLowerCase() ?? []))];
      change({ status: "ready", query, days: days.length, events, unmatched, gaps, jobIds, core: NOT_COUNTED });
    },
    [api, now, begin, change],
  );

  // Reads the Core records of each listed job that is not counted yet. During the count only the progress changes, so the
  // report stays the same. The figures show when the count ends, fails, or stops. Each complete group then counts.
  const countCore = useCallback(async () => {
    const ready = now();
    if (ready.status !== "ready" || ready.core.run.status === "reading") return;
    const counted = new Set(ready.core.countedJobIds);
    const left = ready.jobIds.filter((id) => !counted.has(id));
    if (left.length === 0) return;
    const { isLast, isCurrent } = begin();
    const jobDays = daysOfJobs(ready.events);
    let core: CoreCount = { ...ready.core, gaps: [] };
    const end = (run: CoreCount["run"]) => change({ ...ready, core: { ...core, run } });

    for (let start = 0; start < left.length; start += JOB_GROUP_SIZE) {
      change({ ...ready, core: { ...ready.core, gaps: [], run: { status: "reading", done: start, total: left.length } } });
      const jobIds = left.slice(start, start + JOB_GROUP_SIZE);
      // The search covers the days of the jobs of the group only, because a search of a long period can fail in Core. It
      // adds the day before and the day after, so that a job that crosses midnight is whole.
      const groupDays = jobIds.map((id) => jobDays.get(id) ?? ready.query);
      const period = {
        from: shiftDay(groupDays.map(({ from }) => from).reduce((a, b) => (a < b ? a : b)), -1),
        to: shiftDay(groupDays.map(({ to }) => to).reduce((a, b) => (a > b ? a : b)), 1),
      };
      const read = await safeRead(() => searchCoreRecords(api, { ...period, jobIds }, isCurrent));
      if (!isLast()) return;
      if (!read.ok) {
        if (read.kind === "session-ended" || read.kind === "signed-out") return ended.current();
        return end({ status: "failed", reason: failureText(read) });
      }
      core =
        read.gaps.length > 0
          ? { ...core, gaps: [...core.gaps, ...read.gaps] }
          : {
              ...core,
              countedJobIds: [...core.countedJobIds, ...jobIds],
              records: [...core.records, ...read.rows],
              unmatched: core.unmatched + read.unmatched,
            };
    }
    end({ status: "done" });
  }, [api, now, begin, change]);

  const events = state.status === "ready" ? state.events : undefined;
  const countedJobIds = state.status === "ready" ? state.core.countedJobIds : undefined;
  const records = state.status === "ready" ? state.core.records : undefined;
  const report = useMemo(
    () => (events && countedJobIds && records ? usageReport({ events, core: { countedJobIds, records } }) : undefined),
    [events, countedJobIds, records],
  );
  return { state, report, search, countCore };
}
