import { useCallback, useEffect, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import { DOCX_MIME } from "../../domain/office/docx";
import { specification, specificationDocx, specificationFileName, specificationMarkdown, type Specification } from "../../domain/scheme-doc/document";
import { downloadFile } from "../bundle/download";
import { slowDownText } from "../bundle/useExport";
import { readNotesLookup } from "../notes/save-note";
import { pageWork } from "../synthetic/page-work";
import { readSchemeFacts, type FactsProgress } from "./read-facts";

// The read and the files of the internal specification (slice 13 Task 32). Load sends GET only, so it works on each environment.
// Act is code: it makes the document in the browser. Nothing is written, and nothing goes to the Worker or to browser storage.
// The document stays in React state until the panel closes.

export const SPEC_ERROR = {
  unexpected: "Assist stopped because of an unexpected error. It made no document.",
  sessionEnded: "The session ended before the read was complete. Assist made no document.",
  otherWork: "Other work started on the page, so Assist stopped the read. The document could mix the scheme before and after a change. Read the scheme again after that work.",
  file: (reason: string) => `Assist could not make the Word file. ${reason} Download Markdown has the same text.`,
} as const;

export type SpecificationState =
  | { status: "none" }
  // wait is the text while the queue waits after a refused or failed read.
  | { status: "reading"; startedAt: number; progress?: FactsProgress; wait?: string }
  | { status: "cancelled" }
  | { status: "failed"; text: string }
  | { status: "ready"; document: Specification };

export type FileState = { kind: "none" } | { kind: "making" } | { kind: "done"; name: string } | { kind: "failed"; text: string };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  scheme: OpenScheme;
  // True while other work of the page runs, such as a write. A read then stops.
  off: boolean;
};

const NO_FILE: FileState = { kind: "none" };

export function useSpecification({ session, fetch, onSessionEnded, scheme, off }: Options) {
  const [state, setState] = useState<SpecificationState>({ status: "none" });
  const [file, setFile] = useState<FileState>(NO_FILE);
  // The read of this number is the only one that can change the state. A GET has no time limit, so an old read can end much later.
  const latest = useRef(0);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  // The panel closes, or another scheme opens (the panel has a key for each open).
  useEffect(() => () => void (latest.current += 1), []);

  const stop = useCallback((next: SpecificationState) => {
    latest.current += 1;
    setState((now) => (now.status === "reading" ? next : now));
  }, []);

  useEffect(() => {
    if (off) stop({ status: "failed", text: SPEC_ERROR.otherWork });
  }, [off, stop]);

  const read = useCallback(async () => {
    const own = ++latest.current;
    const { identity } = session;
    const isCurrent = () => latest.current === own && session.current() === identity;
    const show = (next: SpecificationState) => {
      if (isCurrent()) setState(next);
    };
    const startedAt = Date.now();
    setFile(NO_FILE);
    setState({ status: "reading", startedAt });
    let progress: FactsProgress | undefined;
    try {
      // A queue of its own for each read: a GET of a cancelled read that does not end cannot hold the next read.
      const client = pacedReads(createApiClient(session, { fetch })).reads({
        isCurrent,
        onWait: (ms, retry, reason) => show({ status: "reading", startedAt, progress, wait: slowDownText(ms, retry, reason) }),
      });
      const outcome = await readSchemeFacts({
        client,
        environment: identity.environment,
        scheme,
        readNotes: readNotesLookup,
        isCurrent,
        onProgress: (now) => show({ status: "reading", startedAt, progress: (progress = now) }),
      });
      if (latest.current !== own) return;
      if (outcome.kind === "read") return show({ status: "ready", document: specification(outcome.facts, pageWork.date()) });
      // This read is the latest one, so "cancelled" says that another session took the place of this one.
      setState({ status: "failed", text: SPEC_ERROR.sessionEnded });
      if (outcome.kind === "session-ended") ended.current();
    } catch (error) {
      if (latest.current !== own) return;
      if (error instanceof StaleSessionError) return setState({ status: "failed", text: SPEC_ERROR.sessionEnded });
      console.error("Assist product specification:", error);
      setState({ status: "failed", text: SPEC_ERROR.unexpected });
    }
  }, [session, fetch, scheme]);

  const cancel = useCallback(() => stop({ status: "cancelled" }), [stop]);

  const document = state.status === "ready" ? state.document : undefined;
  const save = useCallback(
    async (extension: "md" | "docx") => {
      if (document === undefined) return;
      const own = latest.current;
      const name = specificationFileName(document, extension);
      setFile({ kind: "making" });
      // The page can paint before the writer takes the time.
      await pageWork.pause();
      if (latest.current !== own) return;
      try {
        if (extension === "md") downloadFile(name, new TextEncoder().encode(specificationMarkdown(document)), "text/markdown");
        else downloadFile(name, specificationDocx(document), DOCX_MIME);
        setFile({ kind: "done", name });
      } catch (error) {
        setFile({ kind: "failed", text: extension === "docx" ? SPEC_ERROR.file(error instanceof Error ? error.message : "") : SPEC_ERROR.unexpected });
      }
    },
    [document],
  );

  return { state, file, read, cancel, save };
}
