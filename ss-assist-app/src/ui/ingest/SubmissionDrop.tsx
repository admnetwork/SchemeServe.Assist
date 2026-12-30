import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import {
  CONVERT_MAX_BYTES,
  CONVERT_MIME,
  convertedSubmission,
  convertKind,
  pastedSubmission,
  readSubmission,
  SUBMISSION_MAX_CHARACTERS,
  submissionKind,
  tooLargeToRead,
  type Submission,
  type ConvertKind,
  type SubmissionRefusal,
} from "../../domain/ingest/submission";
import { unreadBlock } from "../../domain/ingest/pdf-layout";
import { parseQuoteRequest, type QuoteRequestRefusal } from "../../domain/quote/quote-request";
import type { JobOutcome } from "../../domain/usage/event";
import type { BrowserInput, JobContext } from "../../domain/usage/job-context";
import { openJob, type Jobs } from "../../jobs/usage/job";
import { CLEAN_TEXT } from "./clean-rule";
import type { ConvertRefusal, ConvertResult } from "./convert-file";
import { readBundle, wantsBundle } from "./read-bundle";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";

// The submission drop, artboard S01, with the build rules of design/README.md: the character limit, .txt and .md only
// in phase 1, one submission at a time, and both conditions of a renewal. Phase 1 takes new business only.
// The text goes to onSubmission and stays in React state. Nothing here logs or stores it.
// Slice 5 Task 11: by default the submission goes to the model, which maps it for the facts review. The person can pick
// the manual form instead, with no model call.
// Slice 5 Task 18: a .pdf or .docx file goes to convert. The browser reads a PDF with pdf.js (Task 18b). The Worker
// converts a DOCX, with no file name. The converted text becomes the submission under the original name, which stays
// in the browser. The pages of a PDF that Assist could not read go with the submission.
// Slice 5 Task 18c (Nic's decision 2 of 2026-11-28): a PDF with no page read, such as a scan, goes on when the model
// maps the submission. Its text is the block of each page not read, and the vision model reads the pages. By hand, the
// drop refuses it, as before.
// Slice 5 Task 16: with an On Cover case of the open scheme open, the purpose "Adjustment" is offered. Otherwise it is
// off, and the reason shows.
// Slice 5 Task 17: with such a case open on a renewable scheme, the purpose "Renewal" is offered. Otherwise it is off,
// and the reason shows with the two conditions (artboard S11).
// Slice 5 Task 18f: the drop takes several files in one action, and a .eml or .msg email. They become one bundle
// (read-bundle.ts). One file that is not an email reads as before.
// Quote request plan Task 21: a .json file, or pasted text that looks like a quote request, is the JSON body of a quote
// call. Code reads it with no model call, and it starts in the mode "request". A refusal of the whole file starts
// nothing. A .json file goes on its own, never in a drop of several files.

const TEXT_ACCEPT = ".txt,.md,text/plain,text/markdown,.json,application/json";

// The email kinds of a bundle drop (Task 18f): .eml (message/rfc822) and Outlook .msg.
const EMAIL_ACCEPT = ".eml,.msg,message/rfc822,application/vnd.ms-outlook";

const LIMIT = SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB");

const VISION = " An image of each page that Assist cannot read goes to the vision model, for one request, when the model maps the submission. This includes each PDF of a bundle.";

export const DROP_TEXT = {
  title: "Drop a submission here, or paste its text",
  lead: (scheme: string) =>
    `The model maps it to the questions of ${scheme}. Assist then shows the facts and each decision for you. Nothing is written until you press Confirm in part 3.`,
  how: "How Assist reads the submission",
  byModel: "Map it with the model",
  byModelNote: "The model gets the text as it is. Assist hides no personal data in it.",
  byHand: "Answer the required questions by hand",
  byHandNote: "By hand, no model reads the submission. Assist shows each required question that has no answer.",
  kinds: `Text or Markdown, .txt or .md, a PDF or DOCX file, which Assist converts to text, or an email, .eml or .msg, with its attachments. A PDF does not leave the browser.${VISION} Drop several files of one submission together. Up to ${LIMIT} characters in all. Or drop or paste the JSON body of a quote call, .json, on its own. Code reads it with no model call.`,
  converting: "Converting the file to text.",
  purpose: "What the submission is for",
  newBusiness: "New business",
  adjustment: "Adjustment",
  renewal: "Renewal",
  purposeNote: "New business makes a new case. An adjustment or a renewal changes the open On Cover case, with a new record.",
  unreadable: "Assist could not read the file.",
  sample: "Use the sample submission",
  sampleNote: "The sample opens the facts review on a fixed sample mapping, with no model call. Its questions are those of scheme 71616.",
} as const;

const REFUSAL: Record<SubmissionRefusal, string> = {
  kind: "Assist cannot read this kind of file. Use a .txt, .md, .pdf, .docx, or .json file, or paste the text.",
  empty: "The submission has no text.",
  "too-long": `The submission has more than ${LIMIT} characters.`,
};

// The refusal of a whole quote request. It names the answer or the ids, never a value of the body.
export function quoteRequestRefusalText(refusal: QuoteRequestRefusal): string {
  switch (refusal.kind) {
    case "not-json":
      return "The quote request is not valid JSON.";
    case "not-object":
      return "The quote request must be one JSON object.";
    case "too-long":
      return `The quote request has more than ${LIMIT} characters.`;
    case "both-ids":
      return "The body has a SchemeId and a CaseId. A new business body has a SchemeId only. An adjustment or a renewal body has a CaseId only.";
    case "no-ids":
      return "The body has no SchemeId and no CaseId.";
    case "pick-new-business":
      return "The body has a SchemeId, so it is new business. Pick New business, then drop the body again.";
    case "other-case":
      return refusal.open === undefined
        ? `The body is for case ${refusal.given}, and no case is open. Open case ${refusal.given}, then pick Adjustment or Renewal.`
        : `The body is for case ${refusal.given}, but the open case is ${refusal.open}. Open case ${refusal.given}, then pick Adjustment or Renewal.`;
    case "not-case-id":
      return "The CaseId of the body is not a case id. Use a whole number.";
    case "pick-case-purpose":
      return `The body is for case ${refusal.caseId}, so it is an adjustment or a renewal. Pick Adjustment or Renewal, then drop the body again.`;
    case "other-scheme":
      return `The body is for scheme ${refusal.given}, but the open scheme is ${refusal.open}.`;
    case "not-scheme-id":
      return "The SchemeId of the body is not a scheme id. Use a whole number.";
    case "no-answers":
      return "The body has no Answers list.";
    case "no-name":
      return `Answer ${refusal.position} has no questionName text.`;
    case "value":
      return `The value of ${refusal.name} is not text or null. Assist does not change a number or a true or false value to text. Put the value in quotes.`;
    case "duplicate":
      return `Two answers have the same name: ${refusal.names.join(" and ")}.`;
    case "with-other-files":
      return "Drop a quote request on its own, with no other file.";
  }
}

// The refusal of a body for the open case when the drop offers no adjustment and no renewal. reason is the reason of
// the off offer, or null when the drop has none.
export function quoteRequestCaseOffText(caseId: number, reason: string | null): string {
  const lead = `The body is for case ${caseId}, so it is an adjustment or a renewal. Assist offers no adjustment and no renewal of this case.`;
  return reason === null ? lead : `${lead} ${reason}`;
}

// With no jobs prop, a job has an id only, and it sends no summary.
const NO_SUMMARIES: Pick<Jobs, "open" | "update" | "endIfCalled"> = { open: openJob, update: () => undefined, endIfCalled: () => undefined };

const NO_SCHEME_OPEN = "Open a scheme before you drop a quote request.";

export const CONVERT_REFUSAL: Record<ConvertRefusal, string> = {
  kind: "Assist converts a PDF or a DOCX file only.",
  "too-large": `The file is larger than ${CONVERT_MAX_BYTES / (1024 * 1024)} MiB.`,
  "not-convertible": "Assist could not get text from the file. A file of scanned pages has no text. Paste the text instead.",
  "too-long": `The converted text has more than ${LIMIT} characters.`,
  failed: "The file conversion failed. Try again, or paste the text.",
  "session-ended": "Your session ended. Sign in again, then try again.",
  forbidden: "You are not allowed to convert files in Assist.",
  "reader-unavailable": "Assist could not load the PDF reader. Reload the page, then try again, or paste the text.",
};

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

// What the submission is for.
export type Purpose = "new-business" | "adjustment" | "renewal";

// Whether the adjustment or the renewal is offered: the text that names the case, or the reason that it is off.
export type AdjustmentOfferView = { offered: true; text: string } | { offered: false; reason: string };

export type SubmissionDropProps = {
  schemeName: string;
  onSubmission: (submission: Submission, mode: DropMode, purpose: Purpose, job: JobContext) => void;
  // The open scheme. A quote request for another scheme is refused.
  schemeId?: number;
  // The open case. An adjustment or a renewal body for another case is refused (quote request plan Task 25).
  caseId?: number;
  // The adjustment purpose. Without it, the adjustment is off with no reason.
  adjustment?: AdjustmentOfferView;
  // The renewal purpose. Without it, the renewal is off with no reason.
  renewal?: AdjustmentOfferView;
  // Opens the facts review on the sample mapping (slice 5 Task 10), with no model call.
  // Not on live: each check on live saves a copy, and the sample is made-up data.
  onSample?: () => void;
  // Each drop or paste opens one usage job (slice 14 Task 10). convert and onSubmission get the same job.
  // Converts a PDF or a DOCX to text through the Worker. With no convert, the drop refuses a PDF or a DOCX.
  convert?: (file: File, kind: ConvertKind, job: JobContext) => Promise<ConvertResult>;
  // Opens each job. It also ends the job of a drop that gives no submission (slice 14 Task 12).
  jobs?: Pick<Jobs, "open" | "update" | "endIfCalled">;
  // Told while the drop holds a pasted text or converts a file.
  onUnsent?: ReportUnsent;
  // The model maps a clean copy only (slice 13 Task 44).
  needsClean?: boolean;
};

export function SubmissionDrop({ schemeName, schemeId, caseId, onSubmission, onSample, convert, adjustment, renewal, jobs = NO_SUMMARIES, onUnsent, needsClean = false }: SubmissionDropProps) {
  const [converting, setConverting] = useState(false);
  const [over, setOver] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  // A file is quick to add again, so only a text needs a question before a leave.
  const hasText = pasted.trim() !== "";
  useUnsent(converting || hasText, onUnsent, hasText ? 1 : 0);
  const [mode, setMode] = useState<ReadMode>("model");
  const [chosen, setChosen] = useState<Purpose>("new-business");
  const adjustOffered = adjustment?.offered === true;
  const renewOffered = renewal?.offered === true;
  // A purpose that is no longer offered falls back to new business.
  let purpose: Purpose = "new-business";
  if (chosen === "adjustment" && adjustOffered) purpose = "adjustment";
  if (chosen === "renewal" && renewOffered) purpose = "renewal";
  const adjustNoteId = useId();
  const renewNoteId = useId();
  const modeName = useId();
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const pasteId = useId();
  // The conversion in flight. A scheme change or the close of the drop makes its result stale, and Assist drops it.
  const generation = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    busy.current = false;
    setConverting(false);
    return () => {
      generation.current += 1;
    };
  }, [schemeName]);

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
  function conversionsOf(run: NonNullable<SubmissionDropProps["convert"]>, job: JobContext) {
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
      return setRefusal(DROP_TEXT.unreadable);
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
      result = { ok: false, text: DROP_TEXT.unreadable };
    }
    const ended = conversions ? conversions.jobWithPages() : job;
    if (own !== generation.current) return endStale(ended, result.ok);
    busy.current = false;
    setConverting(false);
    if (!result.ok) return refuseJob(ended, result.text);
    submit(result.submission, mode, purpose, ended);
  }

  async function convertAndTake(file: File, kind: ConvertKind, run: NonNullable<SubmissionDropProps["convert"]>) {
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

  function usePasted() {
    if (busy.current) return;
    const result = pastedSubmission(pasted);
    if (!result.ok) return setRefusal(REFUSAL[result.reason]);
    const input: BrowserInput = { browserInputKind: result.submission.kind, browserInputBytes: new TextEncoder().encode(pasted).length };
    if (result.submission.kind === "quote-request") {
      if (takeRequest(result.submission, input)) setPasted("");
      return;
    }
    setRefusal(null);
    setPasted("");
    submit(result.submission, mode, purpose, jobs.open(input));
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    void takeFiles(event.dataTransfer?.files ?? null);
  }

  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over", refusal && "submission-drop__zone--refused"]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="submission-drop">
      <div
        role="group"
        aria-label="Submission drop"
        className={zoneClass}
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="submission-drop__title">{DROP_TEXT.title}</span>
        <p className="submission-drop__text">{DROP_TEXT.lead(schemeName)}</p>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button" disabled={converting} onClick={() => input.current?.click()}>
            Choose a file
          </button>
          <button
            type="button"
            className="small-button"
            aria-expanded={pasting}
            disabled={converting}
            onClick={() => setPasting((value) => !value)}
          >
            Paste text
          </button>
          {onSample && (
            <button type="button" className="small-button" onClick={onSample}>
              {DROP_TEXT.sample}
            </button>
          )}
        </div>
        {onSample && <p className="submission-drop__small">{DROP_TEXT.sampleNote}</p>}
        <label htmlFor={inputId} className="visually-hidden">
          Submission file
        </label>
        <input
          id={inputId}
          ref={input}
          type="file"
          multiple
          accept={convert ? `${TEXT_ACCEPT},${EMAIL_ACCEPT},.pdf,.docx,${CONVERT_MIME.pdf},${CONVERT_MIME.docx}` : `${TEXT_ACCEPT},${EMAIL_ACCEPT}`}
          hidden
          onChange={(event) => {
            const files = event.target.files;
            void takeFiles(files).finally(() => {
              if (input.current) input.current.value = "";
            });
          }}
        />
        <p className="submission-drop__small">{needsClean ? DROP_TEXT.kinds.replace(VISION, "") : DROP_TEXT.kinds}</p>
        {converting && (
          <WorkingLine text={DROP_TEXT.converting} size="small" />
        )}
        {refusal && (
          <p className="error" role="alert">
            {refusal}
          </p>
        )}
      </div>
      {pasting && (
        <div className="submission-drop__paste-box">
          <label htmlFor={pasteId} className="submission-drop__heading">
            Submission text
          </label>
          <textarea id={pasteId} className="submission-drop__paste" value={pasted} onChange={(event) => setPasted(event.target.value)} />
          <button type="button" className="primary-button primary-button--small" disabled={converting} onClick={usePasted}>
            Use this text
          </button>
        </div>
      )}
      <fieldset className="submission-drop__how">
        <legend className="submission-drop__heading">{DROP_TEXT.how}</legend>
        {(
          [
            ["model", needsClean ? CLEAN_TEXT.makeCopy : DROP_TEXT.byModel],
            ["manual", DROP_TEXT.byHand],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="submission-drop__mode">
            <input type="radio" name={modeName} value={value} checked={mode === value} onChange={() => setMode(value)} /> {label}
          </label>
        ))}
        {mode === "model" && <p className="submission-drop__small">{needsClean ? CLEAN_TEXT.dropNote : DROP_TEXT.byModelNote}</p>}
        {mode === "manual" && <p className="submission-drop__small">{DROP_TEXT.byHandNote}</p>}
      </fieldset>
      <h3 className="submission-drop__heading">{DROP_TEXT.purpose}</h3>
      <div className="submission-drop__purposes">
        <button
          type="button"
          className="small-button submission-drop__purpose"
          aria-pressed={purpose === "new-business"}
          onClick={() => setChosen("new-business")}
        >
          {DROP_TEXT.newBusiness}
        </button>
        <button
          type="button"
          className="small-button submission-drop__purpose"
          aria-pressed={purpose === "adjustment"}
          disabled={!adjustOffered}
          aria-disabled={!adjustOffered}
          aria-describedby={adjustment === undefined ? undefined : adjustNoteId}
          onClick={() => setChosen("adjustment")}
        >
          {DROP_TEXT.adjustment}
        </button>
        <button
          type="button"
          className="small-button submission-drop__purpose"
          aria-pressed={purpose === "renewal"}
          disabled={!renewOffered}
          aria-disabled={!renewOffered}
          aria-describedby={renewal === undefined ? undefined : renewNoteId}
          onClick={() => setChosen("renewal")}
        >
          {DROP_TEXT.renewal}
        </button>
      </div>
      {adjustment !== undefined && (
        <p id={adjustNoteId} className="submission-drop__small">
          {adjustment.offered ? adjustment.text : adjustment.reason}
        </p>
      )}
      {renewal !== undefined && (
        <p id={renewNoteId} className="submission-drop__small">
          {renewal.offered ? renewal.text : renewal.reason}
        </p>
      )}
      <p className="submission-drop__text">{DROP_TEXT.purposeNote}</p>
    </div>
  );
}
