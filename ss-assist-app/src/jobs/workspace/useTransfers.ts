import { useMemo } from "react";
import type { ChoiceStorage } from "../../domain/bundle/import-choices";
import { incompleteImports } from "../../domain/bundle/import-map";
import { useExport } from "../export/useExport";
import { useImportJob } from "../import/useImportJob";
import type { OpenSchemeRef } from "../loop";
import type { Confirmer, Page } from "./page";

type Options = Page & {
  confirmer: Confirmer;
  storage: ChoiceStorage | null;
  // The scheme of the rules view.
  rulesScheme: OpenSchemeRef | undefined;
};

export function useTransfers({ session, fetch, onSessionEnded, loop, confirmer, storage, rulesScheme }: Options) {
  const { environment } = session.identity;
  // The export of the open scheme. It only reads. The bundle stays in memory until the download starts.
  const exporter = useExport({ session, fetch, onSessionEnded });
  // The import of a bundle (slice 7 Task 6). It is offered only in a session that can write, with no scheme open. The
  // loaded bundle and its mappings go when the person leaves the import view.
  const importJob = useImportJob({ session, fetch, confirmer, storage, onSessionEnded, shown: loop.view.kind === "import", say: (text) => loop.say("assist", text) });
  const importRun = importJob.runner;
  // Slice 2a Task 16: each import of the open scheme on this environment that did not finish, from the import maps in
  // browser storage. The scan runs again for each open of the scheme and after each change of the import map in this
  // tab. A change of a map in another tab shows after the scheme opens again.
  const rulesSchemeId = rulesScheme?.schemeId;
  const rulesOpenId = rulesScheme?.openId;
  const incomplete = useMemo(
    () => (rulesSchemeId === undefined ? [] : incompleteImports(storage, environment, rulesSchemeId)),
    // rulesOpenId and importRun.map are not read here. Each change of them means that the stored maps may differ.
    [storage, environment, rulesSchemeId, rulesOpenId, importRun.map],
  );
  return { exporter, importJob, importRun, incomplete };
}
