import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiFailureKind } from "../../client/api";
import { listSchemeInsurers } from "../../client/insurers";
import { endorsementLibraryPath, getEndorsementRecords } from "../../client/library";
import type { ReadQueue } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import { readEndorsementFile } from "../../domain/build/endorsements/file";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { failureReason } from "../text";
import type { EndorsementLoadState } from "./endorsement-load";
import { ENDORSEMENT_LOAD_TEXT } from "./endorsement-load-words";

// The reads of an endorsement load, slice 11 Task 3. The person gives a file. Assist reads the file, then the
// endorsement library and the insurers of the open scheme, with GET only, through the read queue of the session that
// the bundle export owns (useExport), so that one queue paces every read of the open scheme. The file, the identifiers, and the insurers stay in React state only. Nothing goes to
// browser storage or to the Worker. The load sends no write.

// schemeId is the id of the open scheme. A change of it drops the load of the last scheme (review O5).
type Options = { session: Session; queue: ReadQueue; onSessionEnded: () => void; schemeId: number | undefined };

// The largest file that the load reads. An export of a large library is far below this size.
export const ENDORSEMENT_FILE_MAX_BYTES = 5 * 1024 * 1024;

function ended(kind: ApiFailureKind | "incomplete" | "stopped" | "dropped"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

async function textOf(file: File): Promise<string> {
  const bytes = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : await new Response(file).arrayBuffer();
  return new TextDecoder("utf-8").decode(bytes);
}

type Outcome = EndorsementLoadState | { status: "session-ended" } | { status: "dropped" };

export function useEndorsementLoad({ session, queue, onSessionEnded, schemeId: openSchemeId }: Options) {
  // The state belongs to one scheme. A state of another scheme does not show.
  const [state, setState] = useState<{ schemeId: number; value: EndorsementLoadState } | undefined>(undefined);
  const latest = useRef(0);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );

  const read = useCallback(
    async (file: File, schemeId: number, environment: EnvironmentName, isCurrent: () => boolean, loadId: number): Promise<Outcome> => {
      if (file.size > ENDORSEMENT_FILE_MAX_BYTES) return { status: "failed", reason: ENDORSEMENT_LOAD_TEXT.tooLarge };
      let text: string;
      try {
        text = await textOf(file);
      } catch {
        return { status: "failed", reason: ENDORSEMENT_LOAD_TEXT.fileUnreadable };
      }
      const fileRead = readEndorsementFile(text);
      const fileAt = new Date().toISOString();
      if (!isCurrent()) return { status: "dropped" };

      const reads = queue.reads({ isCurrent });
      const library = await getEndorsementRecords(reads, schemeId, isCurrent);
      if (!library.ok) {
        if (library.kind === "dropped") return { status: "dropped" };
        if (ended(library.kind)) return { status: "session-ended" };
        return { status: "failed", reason: failureReason(ENDORSEMENT_LOAD_TEXT.libraryUnreadable, library.kind, library.status) };
      }
      if (library.data.items.length !== library.data.reported) return { status: "failed", reason: ENDORSEMENT_LOAD_TEXT.libraryIncomplete };
      const libraryAt = new Date().toISOString();
      if (!isCurrent()) return { status: "dropped" };

      const insurers = await listSchemeInsurers(reads, schemeId, isCurrent);
      if (!insurers.ok) {
        if (insurers.kind === "stopped") return { status: "dropped" };
        if (ended(insurers.kind)) return { status: "session-ended" };
        if (insurers.kind === "incomplete") return { status: "failed", reason: ENDORSEMENT_LOAD_TEXT.insurersIncomplete };
        return { status: "failed", reason: failureReason(ENDORSEMENT_LOAD_TEXT.insurersUnreadable, insurers.kind, "status" in insurers ? insurers.status : undefined) };
      }
      const insurersAt = new Date().toISOString();
      if (!isCurrent()) return { status: "dropped" };

      // Only the identifier and the insurer id of each endorsement of the library. The titles and the bodies are not
      // kept.
      const libraryItems = library.data.items.map((item) => ({
        identifier: typeof item.identifier === "string" ? item.identifier : null,
        insurerId: typeof item.insurerId === "number" ? item.insurerId : null,
      }));
      const target = { library: libraryItems, insurers: insurers.data.map(({ insurerId, name }) => ({ id: insurerId, name })) };
      const sources: Source[] = [
        { id: "endorsement-file", name: `Endorsement file ${file.name}`, environment, path: "loaded file", readAt: fileAt, size: { sections: fileRead.sections.length }, note: ENDORSEMENT_LOAD_TEXT.noStorage },
        { id: "endorsement-library", name: "Endorsement library", environment, path: endorsementLibraryPath(schemeId), readAt: libraryAt, size: { endorsements: libraryItems.length }, note: "Identifiers and insurer ids only." },
        { id: "endorsement-insurers", name: "Insurers of the scheme", environment, path: `/insurers/?Schemes=${schemeId}`, readAt: insurersAt, size: { insurers: target.insurers.length } },
      ];
      return { status: "ready", loadId, fileName: file.name, text, read: fileRead, target, sources };
    },
    [queue],
  );

  const load = useCallback(
    async (file: File, schemeId: number, environment: EnvironmentName) => {
      latest.current += 1;
      const loadId = latest.current;
      const isCurrent = () => latest.current === loadId && session.current() !== undefined;
      setState({ schemeId, value: { status: "reading", fileName: file.name } });
      let outcome: Outcome;
      try {
        outcome = await read(file, schemeId, environment, isCurrent, loadId);
      } catch (error) {
        outcome = error instanceof StaleSessionError ? { status: "dropped" } : { status: "failed", reason: ENDORSEMENT_LOAD_TEXT.unexpected };
      }
      if (latest.current !== loadId) return;
      if (outcome.status === "session-ended") {
        setState(undefined);
        endedRef.current();
        return;
      }
      if (outcome.status === "dropped") {
        setState(undefined);
        return;
      }
      setState({ schemeId, value: outcome });
    },
    [read, session],
  );

  const clear = useCallback(() => {
    latest.current += 1;
    setState(undefined);
  }, []);

  // A change of the open scheme drops the load, and stops its reads.
  useEffect(() => {
    clear();
  }, [openSchemeId, clear]);

  const stateFor = useCallback((schemeId: number): EndorsementLoadState => (state && state.schemeId === schemeId ? state.value : { status: "idle" }), [state]);

  return { load, clear, stateFor };
}
