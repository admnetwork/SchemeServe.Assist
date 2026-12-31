import { useEffect } from "react";
import type { Session } from "../../client/session";
import type { MapStorage } from "../../domain/bundle/import-map";
import { useEndorsementLoad } from "../build/useEndorsementLoad";
import { useEndorsementWrite, type EndorsementWriteStart } from "../build/useEndorsementWrite";
import type { Exporter } from "../export/useExport";
import type { Confirmer, Page } from "./page";

type Options = Omit<Page, "loop"> & { confirmer: Confirmer; queue: Exporter["queue"]; storage: MapStorage | null; schemeId: number | undefined };

export function useEndorsements({ session, fetch, onSessionEnded, confirmer, queue, storage, schemeId }: Options) {
  // The endorsement load of the open scheme (slice 11 Task 3). It reads with GET only. The file and the reads stay in
  // its React state, and go when the person leaves the view.
  // Its reads go through the read queue of the bundle export, so one queue paces every read of the open scheme.
  const loader = useEndorsementLoad({ session, queue, onSessionEnded, schemeId });
  // The write of the load (slice 11 Task 4). Only the Confirm of the load panel starts it. It runs with the one step
  // runner of the workspace, and its reads go through the same read queue.
  const writer = useEndorsementWrite({ session, fetch, confirmer, queue, storage });
  return { loader, writer };
}

export type Endorsements = ReturnType<typeof useEndorsements>;

// The file and the reads go when the load panel does not show.
export function useEndorsementEnd({ loader: { clear } }: Endorsements, isShown: boolean): void {
  useEffect(() => {
    if (!isShown) clear();
  }, [isShown, clear]);
}

// The run of the load for the panel, once the file and the scheme are read. Only the Confirm of the panel calls onConfirm.
export function endorsementRun({ loader, writer }: Endorsements, session: Session, schemeId: number, schemeName: string, off: boolean) {
  const load = loader.stateFor(schemeId);
  if (load.status !== "ready") return undefined;
  const { environment, accountId } = session.identity;
  return {
    state: writer.stateFor(schemeId, load.loadId),
    off,
    onConfirm: (review: EndorsementWriteStart["review"]) => void writer.confirm({ schemeId, schemeName, environment, accountId, loadId: load.loadId, sources: load.sources, review, insurers: load.target.insurers }),
  };
}
