import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { checkedText, convertedSubmission, convertKind, pastedSubmission, readSubmission, submissionKind, tooLargeToRead, type SubmissionRefusal, type SubmissionResult } from "../../domain/ingest/submission";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { documentParts, partsCover } from "../../domain/privacy/find";
import type { JobOutcome } from "../../domain/usage/event";
import type { BrowserInput, JobContext } from "../../domain/usage/job-context";
import { convertFile, type ConvertRefusal } from "../../jobs/submission/convert-file";
import { useJobs } from "../../jobs/usage/useJobs";
import { runParts, stoppedParts, waitingPart, type PartProgress } from "./personal-run";

// The document of the panel "Sanitise data" and its run (slice 13 Task 42). The text and the list stay in the React state
// of the panel. They go when the person removes the document or leaves the panel.

// isEdited: the text is not firstText, because the person changed it in the file viewer.
// hasConverted: a file of a bundle was a PDF or a DOCX.
export type PersonalDocument = { name: string; text: string; characters: number; unread: readonly UnreadPage[]; input: BrowserInput; hasConverted?: boolean; isEdited?: boolean; firstText?: string };
export type PersonalRun = { status: "working" | "stopped" | "done"; parts: readonly PartProgress[]; startedAt: number; isAgain: boolean };
export type DocumentRefusal = "kind" | "empty" | "too-long" | "unreadable" | { convert: ConvertRefusal };

type Work = { control: AbortController; job: JobContext };
// given: the document that the panel has from the start, such as a submission.
type Options = { session: Session; fetch: FetchLike; onSessionEnded: () => void; given?: PersonalDocument };

export function useFindPersonal({ session, fetch, onSessionEnded, given }: Options) {
  const [document, setDocument] = useState<PersonalDocument | null>(given ?? null);
  const [run, setRun] = useState<PersonalRun | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [refusal, setRefusal] = useState<DocumentRefusal | null>(null);
  const jobs = useJobs("privacy", session, fetch);
  const work = useRef<Work | null>(null);
  // A new number makes a read in progress stale.
  const reads = useRef(0);
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;

  const finish = useCallback(
    (own: Work, outcome: JobOutcome) => {
      if (work.current === own) work.current = null;
      own.control.abort();
      jobs.end(own.job, outcome);
    },
    [jobs],
  );
  const leave = useCallback(() => {
    reads.current += 1;
    if (work.current !== null) finish(work.current, "abandoned");
  }, [finish]);
  useEffect(() => leave, [leave]);

  const take = useCallback((result: SubmissionResult, input: BrowserInput, unread: readonly UnreadPage[] = []) => {
    if (!result.ok) return setRefusal(result.reason);
    const { name, text, characters } = result.submission;
    setRefusal(null);
    setRun(null);
    setDocument({ name, text, characters, unread, input: { ...input, browserInputChars: characters } });
  }, []);

  const usePasted = useCallback((text: string) => take(pastedSubmission(text), { browserInputKind: "pasted", browserInputBytes: new TextEncoder().encode(text).length }), [take]);

  const useFile = useCallback(
    async (file: File) => {
      const own = (reads.current += 1);
      const toConvert = convertKind(file.name);
      const kind = toConvert ?? submissionKind(file.name);
      if (kind === null || kind === "quote-request") return setRefusal("kind");
      if (toConvert === null && tooLargeToRead(file.size)) return setRefusal("too-long");
      const input: BrowserInput = { browserInputKind: kind, browserInputBytes: file.size, browserInputFiles: 1 };
      setRefusal(null);
      setIsReading(true);
      try {
        if (toConvert === null) {
          const text = await readText(file);
          if (own === reads.current) take(readSubmission(file.name, text), input);
          return;
        }
        // Only a DOCX makes a call. A PDF does not leave the browser.
        const job = jobs.open(input);
        const result = await convertFile(jobs.send(job), file, toConvert);
        jobs.endIfCalled(job, result.ok ? "confirmed" : "failed");
        if (own !== reads.current) return;
        if (!result.ok) {
          setRefusal({ convert: result.reason });
          if (result.reason === "session-ended") ended.current();
          return;
        }
        take(convertedSubmission(file.name, toConvert, result.text), { ...input, ...(result.pages === undefined ? {} : { browserInputPages: result.pages }) }, result.unread);
      } catch {
        if (own === reads.current) setRefusal("unreadable");
      } finally {
        if (own === reads.current) setIsReading(false);
      }
    },
    [jobs, take],
  );

  // One press of the person sends the parts that have no answer. Nothing else calls it.
  const find = useCallback(() => {
    if (document === null || work.current !== null) return;
    const { text } = document;
    const parts = run?.parts ?? documentParts(text).map(waitingPart);
    if (!partsCover(parts, text)) throw new Error("The parts do not hold the whole document.");
    const own: Work = { control: new AbortController(), job: jobs.open(document.input) };
    work.current = own;
    const isCurrent = () => work.current === own && session.current() === session.identity;
    setRun({ status: "working", parts, startedAt: Date.now(), isAgain: run !== null });
    const show = (next: readonly PartProgress[], status: PersonalRun["status"]) => setRun((old) => old && { ...old, parts: next, status });
    runParts({ send: jobs.send(own.job), signal: own.control.signal, current: isCurrent, text, parts, onProgress: (next) => show(next, "working"), onSessionEnded: () => ended.current() })
      .then((next) => {
        if (!isCurrent()) return;
        show(next, "done");
        finish(own, next.some(({ state }) => state === "answered") ? "confirmed" : "failed");
      })
      .catch(() => {
        if (!isCurrent()) return;
        setRun((old) => old && { ...old, status: "stopped", parts: stoppedParts(old.parts) });
        finish(own, "failed");
      });
  }, [document, run, jobs, session, finish]);

  // Stop the calls. The answers that came stay.
  const stop = useCallback(() => {
    if (work.current === null) return;
    finish(work.current, "not-confirmed");
    setRun((old) => old && { ...old, status: "stopped", parts: stoppedParts(old.parts) });
  }, [finish]);

  const remove = useCallback(() => {
    leave();
    setDocument(null);
    setRun(null);
    setRefusal(null);
    setIsReading(false);
  }, [leave]);

  // The edited text of the file viewer (slice 19 Task 26). It takes the place of the document, and its list goes. It gives the
  // reason of a refusal, after the checks of a new text.
  const takeEdits = useCallback(
    (text: string): SubmissionRefusal | undefined => {
      if (document === null) return undefined;
      const result = checkedText(text);
      if (!result.ok) return result.reason;
      leave();
      setRun(null);
      const firstText = document.firstText ?? document.text;
      setDocument({ ...document, isEdited: text !== firstText, firstText, text, characters: result.characters, input: { ...document.input, browserInputChars: result.characters } });
      return undefined;
    },
    [document, leave],
  );

  return { document, run, progress: jobs.progress, isReading, refusal, usePasted, useFile, find, stop, remove, takeEdits };
}

// Blob.text() where the browser has it, else FileReader.
function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsText(file);
  });
}
