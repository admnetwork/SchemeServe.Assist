import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiClient, ApiFailureKind } from "../../client/api";
import { listSchemeInsurers } from "../../client/insurers";
import { getEndorsementRecords } from "../../client/library";
import { ReadStoppedError, type ReadQueue } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import { endorsementOf, writeEndorsementFile, type Endorsement } from "../../domain/build/endorsements/file";
import type { SchemeInsurer } from "../../domain/change/insurers";
import { bytesOf, markdownDocument } from "../../domain/office/file-document";
import { downloadFile } from "../download";
import { failureReason, plural } from "../text";

// Export the endorsements of the open scheme as the endorsement file (slice 11 Task 2).
// Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 2.
// Load: read the insurers of the scheme and the endorsement library of the scheme, every page, with GET only. So the
// export shows on every environment, also live. Act: code writes the file (domain/build/endorsements/file.ts) for all
// insurers, or for one insurer and insurer 0. Apply: no write. The browser downloads the file.
// A read that fails, or a library whose items do not agree with the count that SchemeServe reported, gives no file.
// The reads stay in the React state of this hook. Nothing goes to the Worker or to browser storage.
// Call it in the panel of one scheme, with the scheme id as its key (slice 19 Task 5). The reads and the choice then go when
// the panel closes or the scheme changes.

export const ENDORSEMENT_RESULT_TEXT = {
  insurersUnreadable: "Assist could not read the insurers of the scheme from SchemeServe. Assist made no file.",
  insurersIncomplete:
    "Assist could not read the insurers of the scheme from SchemeServe. SchemeServe sent the list of insurers in parts that do not agree. Assist made no file.",
  libraryUnreadable: "Assist could not read the endorsement library of the scheme from SchemeServe. Assist made no file.",
  libraryIncomplete:
    "Assist could not read every endorsement of the scheme. SchemeServe reported more endorsements than Assist could read. Assist made no file.",
  libraryShape: "SchemeServe sent an endorsement in a form that Assist does not expect. Assist made no file.",
  sessionEnded: "The session ended before the read was complete. Assist made no file.",
  unexpected: "Assist stopped because of an unexpected error. Assist made no file.",
  unnamed: (identifiers: readonly string[]) =>
    `${plural(identifiers.length, "endorsement has", "endorsements have")} an insurer that Assist cannot name: ${identifiers.join(", ")}. The file gives no insurer for ${identifiers.length === 1 ? "it" : "them"}. Write the insurer name in the file before you load it.`,
  readComplete: (endorsements: number, insurers: number) =>
    `Read complete: ${plural(endorsements, "endorsement", "endorsements")}, ${plural(insurers, "insurer", "insurers")}.`,
  done: (name: string, count: number) => `Assist gave ${name} with ${plural(count, "endorsement", "endorsements")}.`,
} as const;

// The name of the file: the environment and the scheme id. No scheme name, so the name needs no escape.
export function endorsementFileName(environment: string, schemeId: number): string {
  return `endorsements-${environment}-${schemeId}.md`;
}

type Library = { endorsements: Endorsement[]; insurers: SchemeInsurer[] };

type Outcome = { kind: "done"; library: Library } | { kind: "failed"; reason: string } | { kind: "session-ended" } | { kind: "dropped" };

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

// Read the insurers and the library of the scheme. Each call is a GET.
async function readLibrary(api: ApiClient, schemeId: number, isCurrent: () => boolean): Promise<Outcome> {
  const insurers = await listSchemeInsurers(api, schemeId, isCurrent);
  if (!insurers.ok) {
    if (insurers.kind === "stopped") return { kind: "dropped" };
    if (insurers.kind === "incomplete") return { kind: "failed", reason: ENDORSEMENT_RESULT_TEXT.insurersIncomplete };
    if (ended(insurers.kind)) return { kind: "session-ended" };
    return { kind: "failed", reason: failureReason(ENDORSEMENT_RESULT_TEXT.insurersUnreadable, insurers.kind, insurers.status) };
  }
  if (!isCurrent()) return { kind: "dropped" };
  const library = await getEndorsementRecords(api, schemeId, isCurrent);
  if (!library.ok) {
    if (library.kind === "dropped") return { kind: "dropped" };
    if (ended(library.kind)) return { kind: "session-ended" };
    return { kind: "failed", reason: failureReason(ENDORSEMENT_RESULT_TEXT.libraryUnreadable, library.kind, library.status) };
  }
  // A short read is a failure, never a short file.
  if (library.data.items.length !== library.data.reported) return { kind: "failed", reason: ENDORSEMENT_RESULT_TEXT.libraryIncomplete };
  const endorsements: Endorsement[] = [];
  for (const item of library.data.items) {
    const endorsement = endorsementOf(item);
    if (endorsement === undefined) return { kind: "failed", reason: ENDORSEMENT_RESULT_TEXT.libraryShape };
    endorsements.push(endorsement);
  }
  return { kind: "done", library: { endorsements, insurers: insurers.data } };
}

// The value of the insurer choice: "all", or the id of one insurer of the scheme.
export type InsurerChoice = "all" | number;

export type EndorsementExportState =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "failed"; reason: string }
  | { status: "ready"; library: Library; done?: string };

export type EndorsementExportOptions = {
  session: Session;
  // The read queue of the session, which the bundle export uses too (useExport). The slice 7 plan keeps one queue
  // for each session API, so the pause and the wait after a 429 stay, and the queue sends one GET at a time.
  queue: ReadQueue;
  onSessionEnded: () => void;
  schemeId: number;
  schemeName: string;
  // True while another run is in progress. The read and the download are then off.
  off?: boolean;
  // Gives a file to the person. Tests can give a double.
  download?: (name: string, bytes: Uint8Array, type: string) => void;
};

export function useEndorsementExport({ session, queue, onSessionEnded, schemeId, schemeName, off = false, download = downloadFile }: EndorsementExportOptions) {
  const [state, setState] = useState<EndorsementExportState>({ status: "idle" });
  const [choice, setChoice] = useState<InsurerChoice>("all");
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  const busy = off || state.status === "reading";
  const environment = session.identity.environment;

  async function readFile() {
    if (busy) return;
    const request = ++latest.current;
    const identity = session.identity;
    const current = () => mounted.current && request === latest.current && session.current() === identity;
    setState({ status: "reading" });
    setChoice("all");
    let outcome: Outcome;
    try {
      outcome = await readLibrary(queue.reads({ isCurrent: current }), schemeId, current);
    } catch (error) {
      // The read queue stops with ReadStoppedError when the read is no longer current.
      if (error instanceof StaleSessionError || error instanceof ReadStoppedError) outcome = { kind: "dropped" };
      else {
        console.error("Assist endorsement export:", error);
        outcome = { kind: "failed", reason: ENDORSEMENT_RESULT_TEXT.unexpected };
      }
    }
    if (!mounted.current) return;
    if (outcome.kind === "session-ended") {
      setState({ status: "failed", reason: ENDORSEMENT_RESULT_TEXT.sessionEnded });
      endedRef.current();
      return;
    }
    if (outcome.kind === "dropped" || !current()) return;
    if (outcome.kind === "failed") setState({ status: "failed", reason: outcome.reason });
    else setState({ status: "ready", library: outcome.library });
  }

  // The file for the chosen insurer. It is written from the reads in memory, so a new choice needs no new read.
  const written = useMemo(() => {
    if (state.status !== "ready") return undefined;
    const { endorsements, insurers } = state.library;
    const chosen = choice === "all" ? endorsements : endorsements.filter((item) => item.insurerId === choice || item.insurerId === 0);
    // An insurer with no name gives no name in the file, so the file reports it as an insurer with no name.
    const names = new Map(insurers.filter((insurer) => insurer.name.trim() !== "").map((insurer) => [insurer.insurerId, insurer.name]));
    const { text, unnamedInsurer } = writeEndorsementFile(chosen, names, { schemeName, environment });
    return { count: chosen.length, unnamedInsurer, file: markdownDocument(endorsementFileName(environment, schemeId), text, "endorsement-export") };
  }, [state, choice, schemeName, environment, schemeId]);

  // A new choice drops the note of the last download, because the note names the file of the last choice.
  const choose = (next: InsurerChoice) => {
    if (state.status !== "ready") return;
    setChoice(next);
    setState({ status: "ready", library: state.library });
  };

  const give = () => {
    if (off || state.status !== "ready" || written === undefined) return;
    const { file, count } = written;
    download(file.name, bytesOf(file), file.type);
    setState({ ...state, done: ENDORSEMENT_RESULT_TEXT.done(file.name, count) });
  };

  return {
    // The read: idle, reading, failed with its reason, or ready with the library. done is the text of the last download.
    state,
    // The insurer whose endorsements go in the file.
    choice,
    busy,
    // The file of the choice, the same as the download. Undefined until a read is complete.
    file: written?.file,
    // The endorsements of the file whose insurer has no name.
    unnamed: written?.unnamedInsurer ?? [],
    // True while a read runs, or while the person has a choice here. Both go when the panel closes.
    hasUnsent: state.status === "reading" || choice !== "all",
    isDownloaded: state.status === "ready" && state.done !== undefined,
    read: () => void readFile(),
    choose,
    give,
  };
}
