import { useEffect, useState } from "react";
import { buildIds } from "../../domain/build/built-bundle";
import { allBatchesDone, entryOf } from "../../domain/bundle/import-map";
import { mappingKey } from "../../domain/bundle/mapping";
import { NO_ACTIVITY } from "../build/build-activity";
import type { SpecContext } from "../build/spec-context";
import type { HandOverActions } from "../build/useHandOver";
import type { useImportJob } from "../import/useImportJob";
import { useJobs } from "../usage/useJobs";
import type { Page } from "./page";

type Options = Pick<Page, "session" | "fetch" | "loop"> & { importJob: ReturnType<typeof useImportJob> };

export function useBuildWork({ session, fetch, loop, importJob }: Options) {
  const { environment } = session.identity;
  const importRun = importJob.runner;
  const importShown = loop.view.kind === "import";
  // Slice 11 Task 15: the build panel stays, hidden, while the import panel shows, so that the person can go back with
  // every choice. It goes when another view shows. The bundle ids stay for the session of the page, in memory only.
  const [buildOpen, setBuildOpen] = useState(false);
  const buildShown = loop.view.kind === "build";
  const buildJobs = useJobs("build", session, fetch);
  const [builtIds] = useState(() => buildIds());
  // Slice 11 Task 22: a build of several minutes must not go with no word to the person. While it makes a call, each control
  // that closes it is off. After that, such a control asks first, when the build has results that are only in this page.
  // Since slice 19 Task 24, one question does this for all work in progress.
  const [activity, setActivity] = useState(NO_ACTIVITY);
  const [buildContext, setBuildContext] = useState<SpecContext>();
  useEffect(() => {
    if (importShown || buildShown) return;
    setBuildOpen(false);
    setActivity(NO_ACTIVITY);
    setBuildContext(undefined);
  }, [importShown, buildShown]);
  // The import made the whole scheme: the map has the scheme that the run created, the batch total, and that many done
  // batches. The map can be in memory only, so this reads the map and not browser storage. An import into an existing scheme
  // does not count, because it does not move the question set.
  const isBuildKept = (bundleId: string | undefined): boolean => {
    const map = bundleId === undefined ? undefined : importRun.mapFor(bundleId, environment);
    return map !== undefined && entryOf(map, mappingKey("scheme", map.bundleId))?.how === "created" && allBatchesDone(map);
  };
  // The built bundle goes to the import panel, which checks it as it checks a loaded bundle. There is no other path to a
  // write (slice 11 Task 15).
  const handOverActions = (importOff: boolean): HandOverActions => ({
    environment,
    ids: builtIds,
    off: importOff,
    schemeOf: (bundleId) => {
      const map = importRun.mapFor(bundleId, environment);
      const made = map && entryOf(map, mappingKey("scheme", bundleId));
      return made?.how === "created" ? { id: made.targetId, name: made.name } : undefined;
    },
    onImport: ({ files, manifest }) => {
      // The build view gives the bundle some time after the click. When the person left the view in that time, the bundle is
      // dropped, so that it does not replace a bundle that the person loaded since.
      if (importOff || !buildShown || !loop.showImport()) return;
      importJob.loadBuilt(files, manifest.bundleId);
    },
    ...(importShown ? { onStale: importJob.dropBuilt } : {}),
  });
  return { buildOpen, setBuildOpen, buildShown, buildJobs, activity, setActivity, buildContext, setBuildContext, isBuildKept, handOverActions };
}

export type BuildWork = ReturnType<typeof useBuildWork>;
