import { useCallback, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads, READ_PAUSE_MS } from "../../client/retry";
import type { Session } from "../../client/session";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { emptyImportMap, importMapFile, loadImportMap, saveImportMap, type ImportMap, type MapStorage } from "../../domain/bundle/import-map";
import type { MappingReview } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import type { Proposal } from "../../domain/proposal";
import type { ConfirmRun, useConfirm } from "../useConfirm";
import { downloadFile } from "./download";
import { importRuns, type ImportProgress } from "./import-steps";

// The run of an import proposal, slice 7 Task 10. Only the person's Confirm calls start. It loads the import map of
// the bundle and the environment from browser storage, builds the step functions (import-steps.ts), and runs them with
// the one step runner of the workspace, so that one run goes at a time. Each change of the map is saved to browser
// storage at once. The map holds ids and names only. The person can download it at any time.
// A second Confirm after a run is a new run of the same proposal. It continues from the map and creates nothing again.

// The wait between two creates of one step. The read queue waits the same time after each read, the pace with which
// the experiment read 1,555 rules on dev with no 429 (retry.ts). A write is never sent again, so the wait is the only
// guard against a 429 on a long run.
export const WRITE_PAUSE_MS = READ_PAUSE_MS;

export type ImportRunState =
  | { status: "idle" }
  | { status: "running"; progress?: ImportProgress }
  | { status: "finished"; run: ConfirmRun }
  | { status: "refused"; reason: string };

export type ImportStart = { plan: ImportPlan; proposal: Proposal; manifest: Manifest; records: readonly BundleRecord[]; review: MappingReview };

type Options = {
  session: Session;
  fetch: FetchLike;
  confirmer: ReturnType<typeof useConfirm>;
  storage: MapStorage | null;
  // Tests give no wait.
  pauseMs?: number;
};

export const RUN_TEXT = {
  busy: "Another run is going, or Assist refused the proposal. Assist wrote nothing.",
} as const;

function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export function useImportRun({ session, fetch, confirmer, storage, pauseMs = WRITE_PAUSE_MS }: Options) {
  const writes = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const queue = useMemo(() => pacedReads(writes), [writes]);
  const [state, setState] = useState<ImportRunState>({ status: "idle" });
  const [map, setMap] = useState<ImportMap | undefined>(undefined);
  // False after browser storage refused a save of the map. The panel then asks for the download.
  const [saved, setSaved] = useState(true);
  const runs = useRef(0);

  // The map of an earlier run for this bundle and environment, so that the panel can say that Confirm continues it.
  const show = useCallback(
    (bundleId: string, environment: ImportPlan["environment"]) => {
      const stored = loadImportMap(storage, bundleId, environment);
      setMap((current) => (current && current.bundleId === bundleId && current.environment === environment ? current : stored));
    },
    [storage],
  );

  const start = useCallback(
    async ({ plan, proposal, manifest, records, review }: ImportStart): Promise<ConfirmRun | undefined> => {
      if (state.status === "running") return undefined;
      const current = (map && map.bundleId === manifest.bundleId && map.environment === plan.environment ? map : undefined) ??
        loadImportMap(storage, manifest.bundleId, plan.environment) ??
        emptyImportMap(manifest.bundleId, plan.environment);
      const built = importRuns({
        writes,
        reads: queue.reads({ isCurrent: () => true }),
        plan,
        manifest,
        records,
        review,
        map: current,
        onMap: (next) => {
          setMap(next);
          setSaved(saveImportMap(storage, next));
        },
        onProgress: (progress) => setState({ status: "running", progress }),
        pause: () => wait(pauseMs),
      });
      if (!built.ok) {
        setState({ status: "refused", reason: built.reason });
        return undefined;
      }
      runs.current += 1;
      setState({ status: "running" });
      // Each run is a new proposal of the runner, because the runner never runs one proposal twice.
      const run = await confirmer.confirm({ ...proposal, id: `${proposal.id}:run-${runs.current}` }, built.runs, (step) => step.included);
      if (!run) {
        setState({ status: "refused", reason: RUN_TEXT.busy });
        return undefined;
      }
      setMap(built.map());
      setState({ status: "finished", run });
      return run;
    },
    [state.status, map, storage, writes, queue, confirmer, pauseMs],
  );

  const download = useCallback(() => {
    if (!map) return;
    const file = importMapFile(map);
    downloadFile(file.name, file.bytes, "application/json");
  }, [map]);

  const clear = useCallback(() => {
    setState({ status: "idle" });
    setMap(undefined);
    setSaved(true);
  }, []);

  return { state, map, saved, show, start, download, clear };
}

export type ImportRunner = ReturnType<typeof useImportRun>;
