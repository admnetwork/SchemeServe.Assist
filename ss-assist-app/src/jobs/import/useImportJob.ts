import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { isAdmSuperUser } from "../../client/claims";
import type { Session } from "../../client/session";
import type { ChoiceStorage } from "../../domain/bundle/import-choices";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { reviewMappings } from "../../domain/bundle/mapping";
import type { LoadedFile } from "../../domain/bundle/read";
import type { useConfirm } from "../useConfirm";
import { useImport, type ImportState } from "./useImport";
import { useImportEnd } from "./useImportEnd";
import { useImportRun } from "./useImportRun";
import { useMapping } from "./useMapping";
import { useTargetScheme } from "./useTargetScheme";
import { importReply, mappingReply, proposalReply } from "./words";

// The import of a bundle (slice 7 Task 6, slice 19 Task 7): the loaded files, the mapping, the existing target scheme, and
// the run. The page calls it once, so that a run goes on when the panel closes. The panel gives the result to
// useImportChoices, which holds the choices and the proposal.
// The files stay in React state only. The mappings and the choices hold ids and names. The choices and the edits stay in
// browser storage until the import closes or completes (slice 2a Task 13), and so does the import map of a run.
// Only the person's Confirm starts a write.

type Options = {
  session: Session;
  fetch: FetchLike;
  // The step runner of the page, so that one write goes at a time.
  confirmer: ReturnType<typeof useConfirm>;
  storage: ChoiceStorage | null;
  onSessionEnded: () => void;
  // True while the page shows the import. The bundle, the mapping, the run state, and the target go when it does not.
  shown: boolean;
  // Adds a line of Assist to the conversation. It holds counts, ids, and environment names only.
  say: (text: string) => void;
};

export function useImportJob({ session, fetch, confirmer, storage, onSessionEnded, shown, say }: Options) {
  const { environment, readOnly, accountId, accessGroup } = session.identity;
  const importer = useImport();
  const mapper = useMapping({ session, fetch, onSessionEnded, storage });
  const runner = useImportRun({ session, fetch, confirmer, storage });
  // The existing target scheme of an import (slice 10 Task 4). It reads the target with GET only, into React state.
  const target = useTargetScheme({ session, fetch });
  const clearImport = importer.clear;
  const clearMapping = mapper.clear;
  const clearRun = runner.clear;
  const clearTarget = target.clear;
  // The built bundle in the panel. isStale: the build changed, so the panel no longer has it.
  const builtId = useRef<string>();
  const [isStale, setStale] = useState(false);
  const clearAll = useCallback(() => {
    builtId.current = undefined;
    clearImport();
    clearMapping();
    clearRun();
    clearTarget();
  }, [clearImport, clearMapping, clearRun, clearTarget]);
  useEffect(() => {
    if (shown) return;
    clearAll();
    setStale(false);
  }, [shown, clearAll]);
  // Slice 2a Task 13: a run that completes the import removes the kept choices.
  useImportEnd(runner.state, runner.map, mapper.forgetKept);

  // A new bundle drops the mappings and the target scheme of the last one.
  const take = (load: () => Promise<ImportState | undefined>, bundleId?: string) => {
    builtId.current = bundleId;
    setStale(false);
    mapper.clear();
    target.clear();
    void load().then((next) => {
      if (next?.status === "checked") say(importReply(next, environment));
    });
  };
  const { state } = importer;

  return {
    environment,
    readOnly,
    accountId,
    settingsReadable: isAdmSuperUser(accessGroup),
    state,
    // Task 12: the stored import map of the bundle on this environment names the batches that are done.
    onLoad: (files: readonly LoadedFile[]) => take(() => importer.load(files, (bundleId) => runner.mapFor(bundleId, environment))),
    // A built bundle is always whole, so its load needs no import map.
    loadBuilt: (files: Map<string, Uint8Array>, bundleId: string) => take(() => importer.loadBuilt(files), bundleId),
    // The build no longer gives this bundle. A run that started goes on, because the person confirmed its bundle. A run that Assist refused
    // before its first step has no import map.
    dropBuilt: (bundleId: string) => {
      if (builtId.current !== bundleId || confirmer.running || runner.running) return;
      const { status } = runner.state;
      if (status !== "idle" && (status !== "refused" || runner.mapFor(bundleId, environment) !== undefined)) return;
      clearAll();
      setStale(true);
    },
    isStale,
    mapping: mapper.read,
    review: mapper.review,
    choices: mapper.choices,
    onMap: () => {
      if (state.status !== "checked" || !state.check.manifest || state.check.problems.length > 0) return;
      void mapper.map(state.check.manifest, state.files, environment).then((done) => {
        if (done?.status === "ready") say(mappingReply(reviewMappings(done.mappings, new Map(), done.target), environment));
      });
    },
    onChoose: mapper.choose,
    ...(mapper.keptEdits ? { keptEdits: mapper.keptEdits } : {}),
    onEdits: mapper.keepEdits,
    areChoicesKept: mapper.isKept,
    earlierLeftOut: mapper.earlierLeftOut,
    onBuilt: (plan: ImportPlan) => say(proposalReply(plan, environment)),
    runner,
    target,
    onLoadMap: (file: LoadedFile & { size?: number }) => {
      const manifest = state.status === "checked" ? state.check.manifest : undefined;
      if (!manifest) return;
      void runner.loadMapFile(file, manifest.bundleId, environment).then((map) => {
        if (map) importer.applyMap(map);
      });
    },
    // Slice 2a Task 18: Close drops the bundle, the review, the run state, and the target, and forgets the kept choices of
    // the bundle. The import map of the batches that are done stays in browser storage. Nothing is written.
    onClose: () => {
      importer.clear();
      mapper.forget();
      runner.clear();
      target.clear();
    },
  };
}
