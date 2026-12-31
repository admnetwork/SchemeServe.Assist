import type { Confirmer, OpenSchemeState, Page } from "../../jobs/workspace/page";
import { BULK_TEXT, checkTarget, useBulkCheck, withBulkCheck } from "./useBulkCheck";
import { useGenerator } from "./useGenerator";
import { useIngestScore } from "./useIngestScore";
import { usePresentation } from "./usePresentation";

type Options = Omit<Page, "loop"> & { scheme: OpenSchemeState; stepRunner: Confirmer; closeFind: () => void };

// The made-up answer sets of the open scheme, their presentations, and their check. This panel is not split yet, so the hook is in
// src/ui (slice 19 Tasks 21 and 22).
export function useAnswerSets({ session, fetch, onSessionEnded, scheme, stepRunner, closeFind }: Options) {
  // The answer sets of the open scheme (slice 13 Task 37). They stay in its React state only. It writes nothing.
  const generator = useGenerator({ session, fetch, onSessionEnded, scheme: scheme.openChoice(), openId: scheme.openCount() });
  // The presentations of those answer sets (slice 13 Task 38). They stay in its React state only, and go with their set.
  const presentations = usePresentation({ session, fetch, onSessionEnded, generator: generator.state, schemeId: scheme.subject?.schemeId });
  // The check of the answer sets with SchemeServe (slice 13 Task 40). Only its button starts it. While it runs, the page
  // waits as during a Confirm.
  const bulkCheck = useBulkCheck({ session, fetch, onSessionEnded, target: checkTarget(scheme.openChoice(), generator.state) });
  const confirmer = withBulkCheck(stepRunner, bulkCheck);
  // An open find panel closes, because another scheme drops the sets and the result.
  const startCheck = () => {
    closeFind();
    bulkCheck.start();
  };
  const { state } = generator;
  // The count of the sets, and if there is a run of the generator.
  const setCount = state.status === "ready" ? (state.run?.sets.length ?? 0) : 0;
  const hasRun = state.status === "ready" && state.run !== null;
  return { generator, presentations, bulkCheck, confirmer, startCheck, setCount, hasRun, chatOff: bulkCheck.running ? BULK_TEXT.chat : undefined };
}

type TestOptions = Pick<Parameters<typeof useIngestScore>[0], "ingest" | "environment" | "generator" | "isBusy"> & { loop: Page["loop"]; closeFind: () => void; askFocus: () => void };

// The test of the ingestion with a made-up document (slice 13 Task 39). Its known answers stay in its React state only.
export function useIngestTest({ loop, closeFind, askFocus, ...options }: TestOptions) {
  const show = () => {
    if (!loop.showIngest()) return false;
    closeFind();
    askFocus();
    return true;
  };
  return useIngestScore({ ...options, show });
}
