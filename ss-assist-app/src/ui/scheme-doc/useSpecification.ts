import { useCallback, useEffect, useRef, useState } from "react";
import { createApiClient, type ApiClient, type CallOptions } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { pacedReads, type ReadPace, type ReadQueue } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import { DOCX_MIME } from "../../domain/office/docx";
import { fileDocument, type FileDocument } from "../../domain/office/file-document";
import { buildDocx, buildFileName, buildMarkdown, type BuildVersion } from "../../domain/scheme-doc/build-layout";
import { specification, specificationDocx, specificationFileName, specificationMarkdown, type Specification } from "../../domain/scheme-doc/document";
import { docxTexts, markdownTexts, notShown, type OtherInsurerSearch } from "../../domain/scheme-doc/other-insurer-check";
import type { SchemeSummary } from "../../domain/scheme-doc/summary";
import { withSummary } from "../../domain/scheme-doc/summary-section";
import type { SchemeFacts } from "../../domain/scheme-doc/types";
import type { SpecificationOff } from "../../jobs/off";
import { downloadFile } from "../../jobs/download";
import { slowDownText } from "../../jobs/export/useExport";
import { readNotesLookup } from "../../jobs/notes/save-note";
import { pageWork } from "../synthetic/page-work";
import { readSchemeFacts, type FactsProgress } from "./read-facts";

// The read and the files of the internal specification (slice 13 Task 32). Load sends GET only, so it works on each environment.
// Act is code: it makes the document in the browser. Nothing is written, and nothing goes to the Worker or to browser storage.
// The document stays in React state until the panel closes.

export const SPEC_ERROR = {
  unexpected: "Assist stopped because of an unexpected error. It made no document.",
  sessionEnded: "The session ended before the read was complete. Assist made no document.",
  otherWork: "Other work started on the page, so Assist stopped the read. The document could mix the scheme before and after a change. Read the scheme again after that work.",
  markdown: "Assist stopped because of an unexpected error. It made no file.",
  notShown: (names: string) => `Assist made no file. The file has data that the page did not show to you: ${names}. Tell the people who support Assist.`,
  docx: (reason: string) => `Assist could not make the Word file. ${reason} Download Markdown has the same text.`,
} as const;

export const NOTE_SAVED_GAP = "A note was saved during the read. This document can have the notes as they were before that save. Read the scheme again to get the new note.";

export type SpecificationState =
  | { status: "none" }
  // wait is the text while the queue waits after a refused or failed read.
  | { status: "reading"; startedAt: number; progress?: FactsProgress; wait?: string }
  | { status: "cancelled" }
  | { status: "failed"; text: string }
  | { status: "ready"; document: Specification };

export type FileState = { kind: "none" } | { kind: "making" } | { kind: "done"; name: string } | { kind: "failed"; text: string };

// The document for one insurer, with the summary and the decisions of the person (slice 13 Task 34).
// kept has the texts with a match that the person kept. waits has what the person must still do. isNow is false when another document shows.
export type InsurerFileInput = Readonly<{ document: Specification; search: OtherInsurerSearch; kept: readonly string[]; waits: readonly unknown[]; isNow: () => boolean }>;

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  scheme: OpenScheme;
  off?: SpecificationOff;
};

const NO_FILE: FileState = { kind: "none" };

// The number of notes is then not certain, so the document does not give it.
const withNoteGap = (facts: SchemeFacts): SchemeFacts => ({ ...facts, counts: { ...facts.counts, notes: null }, gaps: [...facts.gaps, { part: "notes", text: NOTE_SAVED_GAP }] });

// One queue for the life of the panel. A GET has no time limit, so a GET of a cancelled read could hold the next read. Then a new
// queue takes the place of the old one, with the same pace, so a wait after a 429 goes on.
function useReadQueue(session: Session, fetch: FetchLike): () => ReadQueue {
  const pace = useRef<ReadPace>({});
  const now = useRef<{ session: Session; fetch: FetchLike; queue: ReadQueue; calls: { open: number } } | undefined>(undefined);
  return useCallback(() => {
    const { current } = now;
    if (current && current.session === session && current.fetch === fetch && current.calls.open === 0) return current.queue;
    const api = createApiClient(session, { fetch });
    const calls = { open: 0 };
    const get: ApiClient["get"] = async <T,>(path: string, options?: CallOptions) => {
      calls.open += 1;
      try {
        return await api.get<T>(path, options);
      } finally {
        calls.open -= 1;
      }
    };
    const queue = pacedReads({ ...api, get }, { pace: pace.current });
    now.current = { session, fetch, queue, calls };
    return queue;
  }, [session, fetch]);
}

export function useSpecification({ session, fetch, onSessionEnded, scheme, off }: Options) {
  const [state, setState] = useState<SpecificationState>({ status: "none" });
  const [file, setFile] = useState<FileState>(NO_FILE);
  const making = useRef(false);
  // The last download of the document that shows, with the summary that the file has. version is absent for the internal document.
  const [downloaded, setDownloaded] = useState<{ summary?: SchemeSummary; version?: Specification }>();
  const queueNow = useReadQueue(session, fetch);
  // The read of this number is the only one that can change the state.
  const latest = useRef(0);
  const reading = useRef(false);
  const noteSaved = useRef(false);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  // The panel closes, or another scheme opens (the panel has a key for each open).
  useEffect(
    () => () => {
      latest.current += 1;
      reading.current = false;
    },
    [],
  );

  // Only a read stops. A file that Assist makes at this moment goes on.
  const stop = useCallback((next: SpecificationState) => {
    if (!reading.current) return;
    reading.current = false;
    latest.current += 1;
    setState(next);
  }, []);

  useEffect(() => {
    if (off === "work") stop({ status: "failed", text: SPEC_ERROR.otherWork });
    if (off === "note" && reading.current) noteSaved.current = true;
  }, [off, stop]);

  const read = useCallback(async () => {
    const own = ++latest.current;
    const { identity } = session;
    const isLatest = () => latest.current === own;
    const isCurrent = () => isLatest() && session.current() === identity;
    const show = (next: SpecificationState) => {
      if (isCurrent()) setState(next);
    };
    const end = (next: SpecificationState) => {
      reading.current = false;
      setState(next);
    };
    const startedAt = Date.now();
    reading.current = true;
    noteSaved.current = false;
    setFile(NO_FILE);
    setDownloaded(undefined);
    setState({ status: "reading", startedAt });
    let progress: FactsProgress | undefined;
    try {
      const client = queueNow().reads({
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
      if (!isLatest()) return;
      if (outcome.kind === "read") return end({ status: "ready", document: specification(noteSaved.current ? withNoteGap(outcome.facts) : outcome.facts, pageWork.date()) });
      // This read is the latest one, so "cancelled" says that another session took the place of this one.
      end({ status: "failed", text: SPEC_ERROR.sessionEnded });
      if (outcome.kind === "session-ended") ended.current();
    } catch (error) {
      if (!isLatest()) return;
      if (error instanceof StaleSessionError) return end({ status: "failed", text: SPEC_ERROR.sessionEnded });
      console.error("Assist product specification:", error);
      end({ status: "failed", text: SPEC_ERROR.unexpected });
    }
  }, [session, scheme, queueNow]);

  // The line about the last file is not about the document that shows now.
  const clearFile = useCallback(() => setFile((old) => (old.kind === "making" ? old : NO_FILE)), []);
  const cancel = useCallback(() => stop({ status: "cancelled" }), [stop]);

  const document = state.status === "ready" ? state.document : undefined;
  // Makes the file, and gives it to one action: the download or the viewer. The checks are the same for the two. The action gives
  // the line about the file.
  const make = useCallback(
    async (use: (name: string, bytes: Uint8Array, markdown: string | undefined) => FileState, extension: "md" | "docx", summary?: SchemeSummary, insurer?: InsurerFileInput, build?: BuildVersion) => {
      if (document === undefined || making.current || (insurer !== undefined && insurer.waits.length > 0)) return;
      making.current = true;
      const whole = insurer !== undefined ? insurer.document : summary === undefined ? document : withSummary(document, summary);
      const own = latest.current;
      const name = build ? buildFileName(build, extension) : specificationFileName(whole, extension);
      setFile({ kind: "making" });
      try {
        try {
          // The page can paint before the writer takes the time.
          await pageWork.pause();
        } finally {
          making.current = false;
        }
        if (latest.current !== own) return;
        if (insurer !== undefined && !insurer.isNow()) return setFile(NO_FILE);
        const markdown = extension === "md" ? (build ? buildMarkdown(build) : specificationMarkdown(whole)) : undefined;
        const bytes = markdown === undefined ? (build ? buildDocx(build) : specificationDocx(whole)) : new TextEncoder().encode(markdown);
        if (insurer !== undefined) {
          // The last look at the text of the finished file, before it leaves the page.
          const names = notShown(insurer.search, insurer.kept, [name, ...(markdown === undefined ? docxTexts(bytes) : markdownTexts(markdown))]);
          if (names.length > 0) return setFile({ kind: "failed", text: SPEC_ERROR.notShown(names.join(", ")) });
        }
        setFile(use(name, bytes, markdown));
      } catch (error) {
        console.error("Assist product specification:", error);
        setFile({ kind: "failed", text: extension === "docx" ? SPEC_ERROR.docx(error instanceof Error ? error.message : "") : SPEC_ERROR.markdown });
      }
    },
    [document],
  );
  const save = useCallback(
    (extension: "md" | "docx", summary?: SchemeSummary, insurer?: InsurerFileInput, build?: BuildVersion) =>
      make(
        (name, bytes, markdown) => {
          downloadFile(name, bytes, markdown === undefined ? DOCX_MIME : "text/markdown");
          setDownloaded({ summary, version: insurer?.document ?? build?.document });
          return { kind: "done", name };
        },
        extension,
        summary,
        insurer,
        build,
      ),
    [make],
  );
  // Gives the file for the viewer, or undefined when a check stops it. The document still waits for its download.
  const view = useCallback(
    async (extension: "md" | "docx", summary?: SchemeSummary, insurer?: InsurerFileInput, build?: BuildVersion) => {
      let made: FileDocument | undefined;
      // The line about an earlier download stays.
      const before = file.kind === "done" ? file : NO_FILE;
      const use = (name: string, bytes: Uint8Array, markdown: string | undefined): FileState => {
        made = fileDocument({ name, type: markdown === undefined ? DOCX_MIME : "text/markdown", content: markdown ?? bytes, place: "specification" });
        return before;
      };
      await make(use, extension, summary, insurer, build);
      return made;
    },
    [make, file],
  );

  // What the person loses when the panel closes: a read that runs, or a document that they did not download with its summary.
  const isUnsent = (summary?: SchemeSummary, version?: Specification) => state.status === "reading" || (state.status === "ready" && (downloaded === undefined || downloaded.summary !== summary || downloaded.version !== version));
  return { state, file, read, cancel, save, view, clearFile, isUnsent };
}
