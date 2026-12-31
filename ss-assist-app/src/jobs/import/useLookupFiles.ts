import { useCallback, useEffect, useRef, useState } from "react";
import type { ManualLookup } from "../../domain/bundle/large-lookups";
import type { BundleRecord } from "../../domain/bundle/types";
import { downloadFile } from "../download";
import { LOOKUP_FILES_TEXT, lookupFilesZip } from "./lookup-files";

export type LookupFilesState = "idle" | "making" | "failed";

type Input = { lookups: readonly ManualLookup[]; records: readonly BundleRecord[]; environment: string; bundleId: string | undefined };

// The download of the lookup files (slice 19 Task 28). It makes the zip at the click and keeps no copy.
export function useLookupFiles({ lookups, records, environment, bundleId }: Input): { state: LookupFilesState; download: () => void } {
  const [state, setState] = useState<LookupFilesState>("idle");
  // Another bundle, or a page that closes, makes a zip in progress stale.
  const current = useRef({});
  const isMaking = useRef(false);
  useEffect(() => {
    setState("idle");
    isMaking.current = false;
    return () => {
      current.current = {};
    };
  }, [records]);
  const download = useCallback(() => {
    if (isMaking.current || lookups.length === 0 || bundleId === undefined) return;
    const own = current.current;
    isMaking.current = true;
    setState("making");
    void lookupFilesZip(lookups, records, environment).then(
      (zip) => {
        if (own !== current.current) return;
        isMaking.current = false;
        downloadFile(LOOKUP_FILES_TEXT.zipName(environment, bundleId), zip);
        setState("idle");
      },
      (error: unknown) => {
        if (own !== current.current) return;
        console.error("Assist lookup files:", error);
        isMaking.current = false;
        setState("failed");
      },
    );
  }, [lookups, records, environment, bundleId]);
  return { state, download };
}
