import { useCallback, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { ReadQueue } from "../../client/retry";
import type { Session } from "../../client/session";
import type { MapStorage } from "../../domain/bundle/import-map";
import type { LoadReview, TargetInsurer } from "../../domain/build/endorsements/load";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { WRITE_PAUSE_MS } from "../../jobs/write-pause";
import { browserLocks, withRunLock, type LockManagerLike } from "../../jobs/run-lock";
import type { useConfirm } from "../../jobs/useConfirm";
import type { EndorsementLoadRunState } from "./EndorsementLoad";
import { endorsementLoadProposal, endorsementLoadRun } from "../../jobs/build/endorsement-steps";

// The run of an endorsement load, slice 11 Task 4. Only the person's Confirm calls confirm. It builds the proposal of
// one step (endorsement-steps.ts) and runs it with the one step runner of the workspace, so that one run goes at a
// time. The run holds the run lock of the scheme on the environment across the tabs of the browser (run-lock.ts).
// Each create waits WRITE_PAUSE_MS from the last create, as the slice 7 import does. The reads go through the read
// queue of the open scheme. The result stays in React state only.

export const ENDORSEMENT_RUN_TEXT = {
  otherEnvironment: (planned: string, signedIn: string) =>
    `This load is for ${planned}, and you are signed in to ${signedIn}. Assist did not start, and it wrote nothing. Sign in to ${planned}, or load the file again.`,
  refused: "Another run is going, or Assist refused the proposal. Assist wrote nothing.",
  unexpected: "Assist stopped because of an unexpected error. The step may have run. Check the endorsements of the scheme.",
  otherTab: "Another tab of this browser loads endorsements into this scheme. Assist did not start. Wait for it to finish, or close it.",
} as const;

type Options = {
  session: Session;
  fetch: FetchLike;
  confirmer: ReturnType<typeof useConfirm>;
  queue: ReadQueue;
  storage: MapStorage | null;
  // Tests give no wait.
  pauseMs?: number;
  locks?: LockManagerLike;
};

export type EndorsementWriteStart = {
  schemeId: number;
  schemeName: string;
  environment: EnvironmentName;
  accountId: number | string;
  loadId: number;
  sources: Source[];
  review: LoadReview;
  insurers: readonly TargetInsurer[];
};

function keyOf(schemeId: number, loadId: number): string {
  return `${schemeId}:${loadId}`;
}

export function useEndorsementWrite({ session, fetch, confirmer, queue, storage, pauseMs = WRITE_PAUSE_MS, locks = browserLocks() }: Options) {
  const { readOnly, environment: signedIn } = session.identity;
  const writes = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The state belongs to one load of one scheme.
  const [state, setState] = useState<{ key: string; value: EndorsementLoadRunState } | undefined>(undefined);
  const running = useRef(false);
  const [runningNow, setRunningNow] = useState(false);
  const runs = useRef(0);
  const lastWrite = useRef<{ at?: number }>({});

  const confirm = useCallback(
    async (start: EndorsementWriteStart): Promise<void> => {
      const { schemeId, environment, loadId, review } = start;
      if (running.current || !review.ready || readOnly) return;
      // The base of each write comes from the session. So the load must be for the same environment.
      if (environment !== signedIn) {
        setState({ key: keyOf(schemeId, loadId), value: { status: "refused", reason: ENDORSEMENT_RUN_TEXT.otherEnvironment(environment, signedIn) } });
        return;
      }
      running.current = true;
      setRunningNow(true);
      const key = keyOf(schemeId, loadId);
      const set = (value: EndorsementLoadRunState) => setState({ key, value });
      try {
        set({ status: "running" });
        const locked = await withRunLock(`assist.endorsement-load.${environment}.${schemeId}`, { locks, storage }, async (touch) => {
          const built = endorsementLoadRun({
            writes,
            reads: queue.reads({ isCurrent: () => true }),
            readOnly,
            schemeId,
            toCreate: review.toCreate,
            insurerIds: start.insurers.map(({ id }) => id),
            writeGapMs: pauseMs,
            lastWrite: lastWrite.current,
            onProgress: (done, total) => {
              touch();
              set({ status: "running", done, total });
            },
          });
          const proposal = endorsementLoadProposal({ ...start, toCreate: review.toCreate });
          runs.current += 1;
          const result = await confirmer.confirm({ ...proposal, id: `${proposal.id}:run-${runs.current}` }, [built.step], () => true);
          if (!result) {
            set({ status: "refused", reason: ENDORSEMENT_RUN_TEXT.refused });
            return;
          }
          const step = result.result.steps[0];
          set({ status: "finished", state: step.state, ...(step.message ? { message: step.message } : {}), report: built.report() });
        });
        if (!locked.ok) set({ status: "refused", reason: ENDORSEMENT_RUN_TEXT.otherTab });
      } catch {
        // The step may have run, so the load stays locked and Confirm does not show again.
        set({ status: "error", reason: ENDORSEMENT_RUN_TEXT.unexpected });
      } finally {
        running.current = false;
        setRunningNow(false);
      }
    },
    [readOnly, signedIn, writes, queue, confirmer, storage, locks, pauseMs],
  );

  const stateFor = useCallback((schemeId: number, loadId: number): EndorsementLoadRunState => (state && state.key === keyOf(schemeId, loadId) ? state.value : { status: "idle" }), [state]);

  return { confirm, stateFor, running: runningNow };
}
