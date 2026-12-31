import { useEffect, useRef, useState } from "react";
import {
  CONVERT_MAX_BYTES,
  convertedSubmission,
  convertKind,
  pastedSubmission,
  readSubmission,
  submissionKind,
  tooLargeToRead,
  type ConvertKind,
  type Submission,
} from "../../domain/ingest/submission";
import { unreadBlock } from "../../domain/ingest/pdf-layout";
import { parseQuoteRequest, type QuoteRequestRefusal } from "../../domain/quote/quote-request";
import type { JobOutcome } from "../../domain/usage/event";
import type { BrowserInput, JobContext } from "../../domain/usage/job-context";
import { openJob, type Jobs } from "../usage/job";
import type { AdjustmentOfferView, Purpose } from "./adjustment-offer";
import type { ConvertResult } from "./convert-file";
import { CONVERT_REFUSAL, NO_SCHEME_OPEN, quoteRequestCaseOffText, quoteRequestRefusalText, REFUSAL, UNREADABLE_FILE } from "./drop-words";
import { readBundle, wantsBundle } from "./read-bundle";

// The read of a dropped or pasted submission: its kind, its conversion, its refusal, and its usage job. The text stays in
// memory. Nothing here logs or stores it.

// With no jobs prop, a job has an id only, and it sends no summary.
const NO_SUMMARIES: Pick<Jobs, "open" | "update" | "endIfCalled"> = { open: openJob, update: () => undefined, endIfCalled: () => undefined };

// Blob.text() where the browser has it, else FileReader.
function fileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsText(file);
  });
}

// How the submission goes on: to the model mapping, or to the manual form with no model call.
export type ReadMode = "model" | "manual";

// How a dropped submission starts: the read mode, or "request" for a quote request, which code reads.
export type DropMode = ReadMode | "request";

// The pages of a converted file, for the job. 0 for a DOCX, and for a PDF that gives no count of pages. With no page
// read, the refusal lists every page.
function pagesOf(result: ConvertResult): number {
  return result.ok ? (result.pages ?? 0) : (result.unread?.length ?? 0);
}

export type SubmissionDropInput = {
  // A new value drops a conversion in flight, such as the name of another scheme.
  resetKey: string;
  onSubmission: (submission: Submission, mode: DropMode, purpose: Purpose, job: JobContext) => void;
  // The open scheme. A quote request for another scheme is refused.
  schemeId?: number;
  // The open case. An adjustment or a renewal body for another case is refused (quote request plan Task 25).
  caseId?: number;
  // The adjustment purpose. Without it, the adjustment is off with no reason.
  adjustment?: AdjustmentOfferView;
  // The renewal purpose. Without it, the renewal is off with no reason.
  renewal?: AdjustmentOfferView;
  // Each drop or paste opens one usage job (slice 14 Task 10). convert and onSubmission get the same job.
  // Converts a PDF or a DOCX to text through the Worker. With no convert, the drop refuses a PDF or a DOCX.
  convert?: (file: File, kind: ConvertKind, job: JobContext) => Promise<ConvertResult>;
  // Opens each job. It also ends the job of a drop that gives no submission (slice 14 Task 12).
  jobs?: Pick<Jobs, "open" | "update" | "endIfCalled">;
};

export function useSubmissionDrop({ resetKey, schemeId, caseId, onSubmission, convert, adjustment, renewal, jobs = NO_SUMMARIES }: SubmissionDropInput) {
  const [converting, setConverting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [mode, setMode] = useState<ReadMode>("model");
  const [chosen, setPurpose] = useState<Purpose>("new-business");
  const adjustOffered = adjustment?.offered === true;
  const renewOffered = renewal?.offered === true;
  // A purpose that is no longer offered falls back to new business.
  let purpose: Purpose = "new-business";
  if (chosen === "adjustment" && adjustOffered) purpose = "adjustment";
  if (chosen === "renewal" && renewOffered) purpose = "renewal";
  // The conversion in flight. A scheme change or the close of the drop makes its result stale, and Assist drops it.
  const generation = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    busy.current = false;
    setConverting(false);
    return () => {
      generation.current += 1;
    };
  }, [resetKey]);

  // Gives the submission to onSubmission, with its job. The job now also has the count of characters.
  function submit(submission: Submission, how: DropMode, target: Purpose, job: JobContext) {
    onSubmission(submission, how, target, { ...job, browserInputChars: submission.characters });
  }

  // End the job of a drop that gives no submission (slice 14 Task 12). job has the pages of the conversions.
  function endDrop(job: JobContext, outcome: JobOutcome) {
    jobs.update(job);
    jobs.endIfCalled(job, outcome);
  }

  // The person left the drop during its conversion, so no submission starts.
  function endStale(job: JobContext, converted: boolean) {
    endDrop(job, converted ? "not-confirmed" : "failed");
  }

  // The refusal of a drop after its job opened.
  function refuseJob(job: JobContext, text: string) {
    endDrop(job, "failed");
    setRefusal(text);
  }

  // The conversions of one drop. Each sends the job of the drop. jobWithPages gives the job with the pages of the files.
  function conversionsOf(run: NonNullable<SubmissionDropInput["convert"]>, job: JobContext) {
    let pages = 0;
    return {
      convert: async (file: File, kind: ConvertKind): Promise<ConvertResult> => {
        const result = await run(file, kind, job);
        pages += pagesOf(result);
        return result;
      },
      jobWithPages: () => (pages === 0 ? job : { ...job, browserInputPages: pages }),
    };
  }

  async function takeFiles(files: FileList | readonly File[] | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0 || busy.current) return;
    if (list.length > 1 && list.some((file) => submissionKind(file.name) === "quote-request")) return setRefusal(quoteRequestRefusalText({ kind: "with-other-files" }));
    if (wantsBundle(list)) return readAndTake(list);
    const file = list[0]!;
    const toConvert = convertKind(file.name);
    if (toConvert !== null && convert) return convertAndTake(file, toConvert, convert);
    if (submissionKind(file.name) === null) return setRefusal(REFUSAL.kind);
    if (tooLargeToRead(file.size)) return setRefusal(REFUSAL["too-long"]);
    let text: string;
    try {
      text = await fileText(file);
    } catch {
      return setRefusal(UNREADABLE_FILE);
    }
    const result = readSubmission(file.name, text);
    if (!result.ok) return setRefusal(REFUSAL[result.reason]);
    const input: BrowserInput = { browserInputKind: result.submission.kind, browserInputBytes: file.size, browserInputFiles: 1 };
    if (result.submission.kind === "quote-request") return takeRequest(result.submission, input);
    setRefusal(null);
    submit(result.submission, mode, purpose, jobs.open(input));
  }

  // A quote request: code reads the body against the open scheme, the open case, and the purpose. A refusal starts
  // nothing. A body with a SchemeId is new business. A body with a CaseId is an adjustment or a renewal of the open case
  // (Task 25), and starts with the purpose that the person picked.
  function takeRequest(submission: Submission, input: BrowserInput): boolean {
    if (schemeId === undefined) {
      setRefusal(NO_SCHEME_OPEN);
      return false;
    }
    const read = parseQuoteRequest(submission.text, { schemeId, caseId, purpose });
    if (!read.ok) {
      setRefusal(caseOffRefusal(read.refusal) ?? quoteRequestRefusalText(read.refusal));
      return false;
    }
    setRefusal(null);
    submit({ ...submission, request: read.request }, "request", read.request.kind, jobs.open(input));
    return true;
  }

  // A body for the open case with Adjustment and Renewal both off (Task 25 review): the reason of the off offer, not
  // "Pick Adjustment or Renewal". Null for another refusal, or when an offer is on.
  function caseOffRefusal(refusal: QuoteRequestRefusal): string | null {
    if (refusal.kind !== "pick-case-purpose" || adjustOffered || renewOffered) return null;
    const reason = adjustment?.offered === false ? adjustment.reason : renewal?.offered === false ? renewal.reason : null;
    return quoteRequestCaseOffText(refusal.caseId, reason);
  }

  // A bundle of files (Task 18f): each file is read, and the bundle becomes one submission.
  async function readAndTake(list: readonly File[]) {
    setRefusal(null);
    const own = generation.current;
    busy.current = true;
    setConverting(true);
    // The bytes and the count are of the dropped files. An attachment is part of its email.
    const job = jobs.open({ browserInputKind: "bundle", browserInputBytes: list.reduce((sum, file) => sum + file.size, 0), browserInputFiles: list.length });
    const conversions = convert && conversionsOf(convert, job);
    let result: Awaited<ReturnType<typeof readBundle>>;
    try {
      result = await readBundle({ files: list, convert: conversions?.convert });
    } catch {
      result = { ok: false, text: UNREADABLE_FILE };
    }
    const ended = conversions ? conversions.jobWithPages() : job;
    if (own !== generation.current) return endStale(ended, result.ok);
    busy.current = false;
    setConverting(false);
    if (!result.ok) return refuseJob(ended, result.text);
    submit(result.submission, mode, purpose, ended);
  }

  async function convertAndTake(file: File, kind: ConvertKind, run: NonNullable<SubmissionDropInput["convert"]>) {
    if (file.size > CONVERT_MAX_BYTES) return setRefusal(CONVERT_REFUSAL["too-large"]);
    setRefusal(null);
    const own = generation.current;
    busy.current = true;
    setConverting(true);
    const conversions = conversionsOf(run, jobs.open({ browserInputKind: kind, browserInputBytes: file.size, browserInputFiles: 1 }));
    let result: ConvertResult;
    try {
      result = await conversions.convert(file, kind);
    } catch {
      result = { ok: false, reason: "failed" };
    }
    const job = conversions.jobWithPages();
    if (own !== generation.current) return endStale(job, result.ok);
    busy.current = false;
    setConverting(false);
    if (!result.ok && result.reason === "not-convertible" && kind === "pdf" && mode === "model" && (result.unread?.length ?? 0) > 0) {
      const unread = result.unread ?? [];
      result = { ok: true, text: unread.map(unreadBlock).join("\n\n"), unread };
    }
    if (!result.ok) return refuseJob(job, CONVERT_REFUSAL[result.reason]);
    const read = convertedSubmission(file.name, kind, result.text);
    if (!read.ok) return refuseJob(job, REFUSAL[read.reason]);
    // The attach uploads the original file of a converted drop, not the converted text (Nic, 2026-11-27).
    const unreadPages = result.unread !== undefined && result.unread.length > 0 ? { unreadPages: result.unread } : {};
    const fields = (result.formFieldValues ?? 0) > 0 ? { formFieldValues: result.formFieldValues } : {};
    submit({ ...read.submission, original: file, ...unreadPages, ...fields }, mode, purpose, job);
  }

  // Takes a text that the person pasted. True when a submission starts, so the view can clear its box.
  function takeText(text: string): boolean {
    if (busy.current) return false;
    const result = pastedSubmission(text);
    if (!result.ok) {
      setRefusal(REFUSAL[result.reason]);
      return false;
    }
    const input: BrowserInput = { browserInputKind: result.submission.kind, browserInputBytes: new TextEncoder().encode(text).length };
    if (result.submission.kind === "quote-request") return takeRequest(result.submission, input);
    setRefusal(null);
    submit(result.submission, mode, purpose, jobs.open(input));
    return true;
  }

  return { converting, refusal, mode, setMode, purpose, setPurpose, adjustOffered, renewOffered, takeFiles, takeText };
}
