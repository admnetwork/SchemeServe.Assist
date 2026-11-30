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
import type { ConvertRefusal, ConvertResult } from "./convert-file";
import { readBundle, wantsBundle } from "./read-bundle";
import { WorkingLine } from "../parts/WorkingLine";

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

const TEXT_ACCEPT = ".txt,.md,text/plain,text/markdown";

// The email kinds of a bundle drop (Task 18f): .eml (message/rfc822) and Outlook .msg.
const EMAIL_ACCEPT = ".eml,.msg,message/rfc822,application/vnd.ms-outlook";

const LIMIT = SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB");

export const DROP_TEXT = {
  title: "Drop a submission here, or paste its text",
  lead: (scheme: string) =>
    `The model maps it to the questions of ${scheme}. Assist then shows the facts and each decision for you. Nothing is written until you press Confirm in part 3.`,
  how: "How Assist reads the submission",
  byModel: "Map it with the model",
  byHand: "Answer the required questions by hand",
  byHandNote: "By hand, no model reads the submission. Assist shows each required question that has no answer.",
  kinds: `Text or Markdown, .txt or .md, a PDF or DOCX file, which Assist converts to text, or an email, .eml or .msg, with its attachments. A PDF does not leave the browser. An image of each page that Assist cannot read goes to the vision model, for one request, when the model maps the submission. This includes each PDF of a bundle. Drop several files of one submission together. Up to ${LIMIT} characters in all.`,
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
  kind: "Assist cannot read this kind of file. Use a .txt, .md, .pdf, or .docx file, or paste the text.",
  empty: "The submission has no text.",
  "too-long": `The submission has more than ${LIMIT} characters.`,
};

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

// What the submission is for.
export type Purpose = "new-business" | "adjustment" | "renewal";

// Whether the adjustment or the renewal is offered: the text that names the case, or the reason that it is off.
export type AdjustmentOfferView = { offered: true; text: string } | { offered: false; reason: string };

export type SubmissionDropProps = {
  schemeName: string;
  onSubmission: (submission: Submission, mode: ReadMode, purpose: Purpose) => void;
  // The adjustment purpose. Without it, the adjustment is off with no reason.
  adjustment?: AdjustmentOfferView;
  // The renewal purpose. Without it, the renewal is off with no reason.
  renewal?: AdjustmentOfferView;
  // Opens the facts review on the sample mapping (slice 5 Task 10), with no model call.
  // Not on live: each check on live saves a copy, and the sample is made-up data.
  onSample?: () => void;
  // Converts a PDF or a DOCX to text through the Worker. With no convert, the drop refuses a PDF or a DOCX.
  convert?: (file: File, kind: ConvertKind) => Promise<ConvertResult>;
};

export function SubmissionDrop({ schemeName, onSubmission, onSample, convert, adjustment, renewal }: SubmissionDropProps) {
  const [converting, setConverting] = useState(false);
  const [over, setOver] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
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

  async function takeFiles(files: FileList | readonly File[] | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0 || busy.current) return;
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
    setRefusal(null);
    onSubmission(result.submission, mode, purpose);
  }

  // A bundle of files (Task 18f): each file is read, and the bundle becomes one submission.
  async function readAndTake(list: readonly File[]) {
    setRefusal(null);
    const own = generation.current;
    busy.current = true;
    setConverting(true);
    let result: Awaited<ReturnType<typeof readBundle>>;
    try {
      result = await readBundle({ files: list, convert });
    } catch {
      result = { ok: false, text: DROP_TEXT.unreadable };
    }
    if (own !== generation.current) return;
    busy.current = false;
    setConverting(false);
    if (!result.ok) return setRefusal(result.text);
    onSubmission(result.submission, mode, purpose);
  }

  async function convertAndTake(file: File, kind: ConvertKind, run: NonNullable<SubmissionDropProps["convert"]>) {
    if (file.size > CONVERT_MAX_BYTES) return setRefusal(CONVERT_REFUSAL["too-large"]);
    setRefusal(null);
    const own = generation.current;
    busy.current = true;
    setConverting(true);
    let result: ConvertResult;
    try {
      result = await run(file, kind);
    } catch {
      result = { ok: false, reason: "failed" };
    }
    if (own !== generation.current) return;
    busy.current = false;
    setConverting(false);
    if (!result.ok && result.reason === "not-convertible" && kind === "pdf" && mode === "model" && (result.unread?.length ?? 0) > 0) {
      const unread = result.unread ?? [];
      result = { ok: true, text: unread.map(unreadBlock).join("\n\n"), unread };
    }
    if (!result.ok) return setRefusal(CONVERT_REFUSAL[result.reason]);
    const read = convertedSubmission(file.name, kind, result.text);
    if (!read.ok) return setRefusal(REFUSAL[read.reason]);
    // The attach uploads the original file of a converted drop, not the converted text (Nic, 2026-11-27).
    const unreadPages = result.unread !== undefined && result.unread.length > 0 ? { unreadPages: result.unread } : {};
    const fields = (result.formFieldValues ?? 0) > 0 ? { formFieldValues: result.formFieldValues } : {};
    onSubmission({ ...read.submission, original: file, ...unreadPages, ...fields }, mode, purpose);
  }

  function usePasted() {
    if (busy.current) return;
    const result = pastedSubmission(pasted);
    if (!result.ok) return setRefusal(REFUSAL[result.reason]);
    setRefusal(null);
    setPasted("");
    onSubmission(result.submission, mode, purpose);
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
        <p className="submission-drop__small">{DROP_TEXT.kinds}</p>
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
            ["model", DROP_TEXT.byModel],
            ["manual", DROP_TEXT.byHand],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="submission-drop__mode">
            <input type="radio" name={modeName} value={value} checked={mode === value} onChange={() => setMode(value)} /> {label}
          </label>
        ))}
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
