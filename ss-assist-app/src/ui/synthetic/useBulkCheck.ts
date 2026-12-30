import { useCallback, useEffect, useRef, useState } from "react";
import { createApiClient, WRITE_TIMEOUT_MS, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { initialise, validateAll, type QuoteType } from "../../client/quote";
import { StaleSessionError, type Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import type { SetCheck } from "../../domain/synthetic/bulk-check";
import type { MadeSet } from "../../domain/synthetic/make-sets";
import { failureReason } from "../text";
import type { useConfirm } from "../useConfirm";
import type { GeneratorState } from "./useGenerator";

// The bulk check (slice 13 Task 40). One press by the person sends each made-up answer set to the validation check of Core,
// one at a time. No tool of the chat can start it.
// Core stores the request and the reply of each check under the id of the user (QuoteApi/DAL/QuoteBlobService.cs:34-98,
// :241-248). It makes no case, client, document, email, or event (QuoteApi/BLL/ValidationService.cs:92-137).
// Core adds the answers of a check to the request that it holds under the same id (QuoteBlobService.cs:100-140). So each set
// gets its own request id from :initialise. With one id, an answer of an earlier set would stay in the next check.
// The check is not a business write (CHECK_ROUTES in src/client/allowlist.ts). This run still follows the rules of a write:
// no other write at the same time. It never runs on live, because each check saves a copy and the answers are made-up data. The
// sample of the submission drop has the same rule (SubmissionDrop.tsx).
// The run and its result belong to one list of sets, in React state only. When the list goes, the run ends after its call.

// The run ends after this many failures in a row.
const MAX_FAILURES = 3;

export const BULK_TEXT = {
  live: "Assist does not check made-up answer sets on live, because SchemeServe saves a copy of each check, and the answers are made-up data. \"Check now\" in a quote form still checks one set of answers.",
  notPublished: "SchemeServe checks the published version of a question set only. These answer sets come from a version that is not published, so a question that is only in that version would look like a fault. Open the published version, and make the sets there.",
  empty: "The set has no answer, so there is nothing to check.",
  notReached: "The run ended before this set.",
  stopped: "You stopped the check.",
  unauthorized: "The run ended because SchemeServe refused the sign-in (status 401).",
  failures: `The run ended after ${MAX_FAILURES} failures in a row.`,
  otherSet: "The run ended because SchemeServe now has another published question set. Read again, and make the sets again.",
  unexpected: "The run ended because of an unexpected error.",
  notStarted: "SchemeServe did not start the check.",
  notChecked: "SchemeServe gave no result.",
  startTimeout: "SchemeServe did not answer in time, so Assist sent no check.",
  startNetwork: "Assist could not connect to SchemeServe, so it sent no check.",
  timeout: "SchemeServe did not answer in time. It can still have done the check.",
  network: "Assist lost the connection to SchemeServe. SchemeServe can still have done the check.",
  chat: "Assist checks answer sets with SchemeServe now. No tool of the chat runs until the check ends.",
  version: "Assist checks answer sets with SchemeServe. The version cannot change until the check ends.",
  wait: "Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.",
} as const;

export type CheckTarget = { schemeId: number; questionSetId: number | undefined; quoteType: QuoteType; sets: readonly MadeSet[] };

export type BulkRun = {
  checks: readonly SetCheck[];
  // The number of the set that SchemeServe checks now, or null.
  working: number | null;
  startedAt: number;
  stopping: boolean;
  // Why the run ended before the last set, or null.
  ended: string | null;
};

// The sets that the person can check: a list that is ready, of the open scheme.
export function checkTarget(scheme: OpenScheme | undefined, state: GeneratorState): CheckTarget | undefined {
  if (scheme === undefined || state.status !== "ready" || state.run === null || state.run.working !== null || state.run.sets.length === 0) return undefined;
  return { schemeId: scheme.schemeId, questionSetId: state.data.set.questionSetId, quoteType: state.run.request.quoteType, sets: state.run.sets };
}

// end: the run cannot go on. gone: nobody waits for the result now.
type Outcome = { kind: "checked"; result: Extract<SetCheck, { kind: "checked" }>["result"] } | { kind: "failed"; reason: string; end?: string } | { kind: "session-ended" } | { kind: "gone" };

function failed(base: string, kind: ApiFailureKind, status: number | undefined): Outcome {
  if (kind === "session-ended" || kind === "signed-out") return { kind: "session-ended" };
  if (kind === "unauthorized" || kind === "unauthorized-after-send") return { kind: "failed", reason: `${base} SchemeServe returned status 401.`, end: BULK_TEXT.unauthorized };
  if (kind === "timeout") return { kind: "failed", reason: BULK_TEXT.timeout };
  if (kind === "network") return { kind: "failed", reason: BULK_TEXT.network };
  if (kind === "bad-json") return { kind: "failed", reason: `${base} Assist could not read the answer.` };
  return { kind: "failed", reason: failureReason(base, kind, status) };
}

// Check one set. Each call goes out one time. Only a 401 on the first call, which is a GET, can make the client send it again.
async function checkSet(api: ApiClient, target: CheckTarget & { questionSetId: number }, set: MadeSet, isCurrent: () => boolean): Promise<Outcome> {
  const { schemeId, questionSetId, quoteType } = target;
  const start = await initialise(api, schemeId, quoteType);
  if (!isCurrent()) return { kind: "gone" };
  // No check went out yet, so the result of a lost call is known.
  if (!start.ok && start.kind === "timeout") return { kind: "failed", reason: BULK_TEXT.startTimeout };
  if (!start.ok && start.kind === "network") return { kind: "failed", reason: BULK_TEXT.startNetwork };
  if (!start.ok) return failed(BULK_TEXT.notStarted, start.kind, start.status);
  if (start.data.questionSetId !== questionSetId) return { kind: "failed", reason: BULK_TEXT.notStarted, end: BULK_TEXT.otherSet };
  // Core keeps the defaults that it saved, and Assist reads them in the same way (src/domain/synthetic/core-check.ts). So only
  // the answers of the set go out.
  const reply = await validateAll(api, { requestId: start.data.requestId, schemeId, questionSetId, quoteType }, set.answers.answers);
  return reply.ok ? { kind: "checked", result: reply.data } : failed(BULK_TEXT.notChecked, reply.kind, reply.status);
}

type Options = { session: Session; fetch: FetchLike; onSessionEnded: () => void; target: CheckTarget | undefined };

const hasSetId = (target: CheckTarget): target is CheckTarget & { questionSetId: number } => target.questionSetId !== undefined && target.questionSetId > 0;

// The own login on live is read-only, so readOnly adds no other case today. It keeps the rule of a write.
const isOff = ({ identity }: Session): boolean => identity.environment === "live" || identity.readOnly;

export function useBulkCheck({ session, fetch, onSessionEnded, target }: Options) {
  const [kept, setKept] = useState<{ sets: readonly MadeSet[]; run: BulkRun } | null>(null);
  const [running, setRunning] = useState(false);
  // A ref, so a second press before the next render finds the first run.
  const active = useRef(false);
  const stopping = useRef(false);
  const mounted = useRef(false);
  const targetNow = useRef(target);
  targetNow.current = target;
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // An unpublished set has the id 0 (QuestionSetsApi/DAL/QuestionSetsData.cs:221, BLL/QuestionSetSerializerService.cs:129), and
  // Core refuses it (QuoteApi/Models/Validation/QuoteRequest.cs:24-25).
  const problem = target === undefined ? null : isOff(session) ? BULK_TEXT.live : hasSetId(target) ? null : BULK_TEXT.notPublished;

  const start = useCallback(() => {
    const own = targetNow.current;
    if (own === undefined || !hasSetId(own) || isOff(session) || active.current) return;
    active.current = true;
    stopping.current = false;
    setRunning(true);
    const { sets } = own;
    const isCurrent = () => mounted.current && targetNow.current?.sets === sets && session.current() === session.identity;
    let run: BulkRun = { checks: [], working: null, startedAt: Date.now(), stopping: false, ended: null };
    const show = (change: Partial<BulkRun>) => {
      run = { ...run, ...change, stopping: stopping.current };
      if (mounted.current && targetNow.current?.sets === sets) setKept({ sets, run });
    };
    // A read has no time limit in the client, so the run gives it the limit of a write.
    const api = createApiClient(session, { fetch: (url, init) => fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS) }) });

    const work = async () => {
      let inRow = 0;
      for (const set of sets) {
        if (!isCurrent()) return;
        if (stopping.current) return end(BULK_TEXT.stopped);
        if (inRow === MAX_FAILURES) return end(BULK_TEXT.failures);
        show({ working: set.number });
        if (set.answers.answers.length === 0) {
          show({ checks: [...run.checks, { set, kind: "not-checked", reason: BULK_TEXT.empty }] });
          continue;
        }
        const outcome = await checkSet(api, own, set, isCurrent);
        if (outcome.kind === "session-ended") {
          if (mounted.current) ended.current();
          return;
        }
        if (outcome.kind === "gone") return;
        inRow = outcome.kind === "checked" ? 0 : inRow + 1;
        const check: SetCheck = outcome.kind === "checked" ? { set, kind: "checked", result: outcome.result } : { set, kind: "not-checked", reason: outcome.reason };
        show({ checks: [...run.checks, check] });
        if (outcome.kind === "failed" && outcome.end !== undefined) return end(outcome.end);
      }
      show({ working: null });
    };
    const end = (reason: string) => {
      const rest = sets.slice(run.checks.length).map((set): SetCheck => ({ set, kind: "not-checked", reason: BULK_TEXT.notReached }));
      show({ checks: [...run.checks, ...rest], working: null, ended: reason });
    };
    void work()
      .catch((error: unknown) => {
        if (!(error instanceof StaleSessionError)) end(BULK_TEXT.unexpected);
      })
      .finally(() => {
        active.current = false;
        if (mounted.current) setRunning(false);
      });
  }, [session, fetch]);

  // The set that SchemeServe checks now goes to its end.
  const stop = useCallback(() => {
    if (!active.current) return;
    stopping.current = true;
    setKept((old) => old && { ...old, run: { ...old.run, stopping: true } });
  }, []);

  const isRunning = useCallback(() => active.current, []);

  return { target, problem, running, isRunning, run: kept !== null && kept.sets === target?.sets ? kept.run : null, start, stop };
}

export type BulkCheck = ReturnType<typeof useBulkCheck>;

// The step runner of the workspace while a bulk check can run. During a check, each control that waits for a Confirm waits
// for the check too, and no Confirm starts.
export function withBulkCheck(confirmer: ReturnType<typeof useConfirm>, { running, isRunning }: Pick<BulkCheck, "running" | "isRunning">): ReturnType<typeof useConfirm> {
  return { ...confirmer, running: confirmer.running || running, confirm: async (...input) => (isRunning() ? undefined : confirmer.confirm(...input)) };
}
