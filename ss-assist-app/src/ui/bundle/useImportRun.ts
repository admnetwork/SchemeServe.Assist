import { useCallback, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads, READ_PAUSE_MS } from "../../client/retry";
import type { Session } from "../../client/session";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { emptyImportMap, importMapFile, loadImportMap, saveImportMap, type ImportMap, type MapStorage } from "../../domain/bundle/import-map";
import type { MappingReview, TargetItem } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import type { Proposal } from "../../domain/proposal";
import type { ConfirmRun, useConfirm } from "../useConfirm";
import { downloadFile } from "./download";
import { importResultMarkdown } from "./import-result";
import { importRuns, type ImportProgress, type MissingItem } from "./import-steps";

// The run of an import proposal, slice 7 Task 10. Only the person's Confirm calls start. It loads the import map of
// the bundle and the environment from browser storage, builds the step functions (import-steps.ts), and runs them with
// the one step runner of the workspace, so that one run goes at a time. Each change of the map is saved to browser
// storage at once. The map holds ids and names only. The person can download it, and the result as markdown.
// A second Confirm after a run is a new run of the same proposal. It continues from the map and creates nothing again.
// recreate creates one missing item again, behind its own Confirm in the panel (Nic, 2026-11-30).

// The wait from the last create of the run before the next create (Nic, 2026-11-30: keep 1 second). The read queue
// waits the same time after each read, the pace with which the experiment read 1,555 rules on dev with no 429
// (retry.ts). A write is never sent again, so the wait is the only guard against a 429 on a long run.
export const WRITE_PAUSE_MS = READ_PAUSE_MS;

export type ImportRunState =
  | { status: "idle" }
  | { status: "running"; progress?: ImportProgress }
  | { status: "finished"; run: ConfirmRun }
  | { status: "refused"; reason: string };

export type ImportStart = {
  plan: ImportPlan;
  proposal: Proposal;
  manifest: Manifest;
  records: readonly BundleRecord[];
  review: MappingReview;
  target: { insurers: readonly TargetItem[]; lookups: readonly TargetItem[] };
};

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

export function useImportRun({ session, fetch, confirmer, storage, pauseMs = WRITE_PAUSE_MS }: Options) {
  const writes = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const queue = useMemo(() => pacedReads(writes), [writes]);
  const [state, setState] = useState<ImportRunState>({ status: "idle" });
  const [map, setMap] = useState<ImportMap | undefined>(undefined);
  const [missing, setMissing] = useState<MissingItem[]>([]);
  // False after browser storage refused a save of the map. The panel then asks for the download.
  const [saved, setSaved] = useState(true);
  const runs = useRef(0);
  // A ref, so that a second click before the next render finds the first run (review O6).
  const running = useRef(false);
  const mapRef = useRef<ImportMap | undefined>(undefined);
  mapRef.current = map;
  // The last start, so that recreate can run the same proposal for one item.
  const last = useRef<ImportStart | undefined>(undefined);
  const lastPlan = useRef<ImportPlan | undefined>(undefined);

  // The map of an earlier run for this bundle and environment, so that the panel can say that Confirm continues it.
  const show = useCallback(
    (bundleId: string, environment: ImportPlan["environment"]) => {
      const stored = loadImportMap(storage, bundleId, environment);
      setMap((current) => (current && current.bundleId === bundleId && current.environment === environment ? current : stored));
    },
    [storage],
  );

  const run = useCallback(
    async (start: ImportStart, only?: ReadonlySet<string>): Promise<ConfirmRun | undefined> => {
      if (running.current) return undefined;
      running.current = true;
      try {
        const { plan, proposal, manifest, records, review, target } = start;
        const held = mapRef.current;
        const current = (held && held.bundleId === manifest.bundleId && held.environment === plan.environment ? held : undefined) ??
          loadImportMap(storage, manifest.bundleId, plan.environment) ??
          emptyImportMap(manifest.bundleId, plan.environment);
        const found: MissingItem[] = [];
        const built = importRuns({
          writes,
          // The reads go on when the person leaves the view. Each write still needs the session: after a sign-out the
          // client sends no write (api.ts).
          reads: queue.reads({ isCurrent: () => true }),
          plan,
          manifest,
          records,
          review,
          target,
          map: current,
          onMap: (next) => {
            mapRef.current = next;
            setMap(next);
            setSaved(saveImportMap(storage, next));
          },
          onProgress: (progress) => setState({ status: "running", progress }),
          onMissing: (item) => found.push(item),
          ...(only ? { only } : {}),
          writeGapMs: pauseMs,
        });
        if (!built.ok) {
          setState({ status: "refused", reason: built.reason });
          return undefined;
        }
        last.current = start;
        lastPlan.current = plan;
        runs.current += 1;
        setState({ status: "running" });
        // Each run is a new proposal of the runner, because the runner never runs one proposal twice.
        const result = await confirmer.confirm({ ...proposal, id: `${proposal.id}:run-${runs.current}` }, built.runs, (step) => step.included);
        if (!result) {
          setState({ status: "refused", reason: RUN_TEXT.busy });
          return undefined;
        }
        setMap(built.map());
        setMissing(found);
        setState({ status: "finished", run: result });
        return result;
      } finally {
        running.current = false;
      }
    },
    [storage, writes, queue, confirmer, pauseMs],
  );

  const start = useCallback((input: ImportStart) => run(input), [run]);

  // Create one missing item again. The panel calls it only after the person's own Confirm for that item.
  const recreate = useCallback(
    (key: string) => {
      const input = last.current;
      if (!input) return Promise.resolve(undefined);
      return run(input, new Set([key]));
    },
    [run],
  );

  const download = useCallback(() => {
    if (!map) return;
    const file = importMapFile(map);
    downloadFile(file.name, file.bytes, "application/json");
  }, [map]);

  const downloadResult = useCallback(() => {
    const plan = lastPlan.current;
    if (state.status !== "finished" || !plan) return;
    const text = importResultMarkdown(plan, state.run, map);
    downloadFile(`import-result-${plan.bundleId.replace(/[^A-Za-z0-9_-]/g, "_")}-${plan.environment}.md`, new TextEncoder().encode(text), "text/markdown");
  }, [state, map]);

  const clear = useCallback(() => {
    setState({ status: "idle" });
    setMap(undefined);
    setMissing([]);
    setSaved(true);
    last.current = undefined;
  }, []);

  return { state, map, saved, missing, show, start, recreate, download, downloadResult, clear };
}

export type ImportRunner = ReturnType<typeof useImportRun>;
