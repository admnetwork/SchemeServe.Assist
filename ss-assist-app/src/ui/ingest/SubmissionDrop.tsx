import { useId, useRef, useState } from "react";
import { CONVERT_MIME, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import type { AdjustmentOfferView } from "../../jobs/submission/adjustment-offer";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { JobIcon } from "../icons";
import { useDropZone } from "../parts/useDropZone";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { useSubmissionDrop, type SubmissionDropInput } from "../../jobs/submission/useSubmissionDrop";

// The build panel takes the words from here until its own split (slice 19 Task 15).
export { CONVERT_REFUSAL } from "../../jobs/submission/drop-words";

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
  // The line of the kinds. The full text is behind "More about the files" (N9 of slice 19).
  kindsShort: `Text, Markdown, PDF, DOCX, email, or the JSON body of a quote call. Up to ${LIMIT} characters.`,
  kindsMore: "More about the files",
  kinds: `Text or Markdown, .txt or .md, a PDF or DOCX file, which Assist converts to text, or an email, .eml or .msg, with its attachments. A PDF does not leave the browser.${VISION} Drop several files of one submission together. Up to ${LIMIT} characters in all. Or drop or paste the JSON body of a quote call, .json, on its own. Code reads it with no model call.`,
  converting: "Converting the file to text.",
  purpose: "What the submission is for",
  newBusiness: "New business",
  adjustment: "Adjustment",
  renewal: "Renewal",
  purposeNote: "New business makes a new case. An adjustment or a renewal changes the open On Cover case, with a new record.",
  sample: "Use the sample submission",
  sampleNote: "The sample opens the facts review on a fixed sample mapping, with no model call. Its questions are those of scheme 71616.",
} as const;

export type SubmissionDropProps = Omit<SubmissionDropInput, "resetKey"> & {
  schemeName: string;
  // Opens the facts review on the sample mapping (slice 5 Task 10), with no model call.
  // Not on live: each check on live saves a copy, and the sample is made-up data.
  onSample?: () => void;
  // Told while the drop holds a pasted text or converts a file.
  onUnsent?: ReportUnsent;
  // The model maps a clean copy only (slice 13 Task 44).
  needsClean?: boolean;
};

// The purpose that changes the open case. The button holds the case that it changes, or the reason that it is off (N10 of slice
// 19). Its name is the purpose only, and the text describes it.
function CasePurposeButton({ label, pressed, offered, offer, onPress }: { label: string; pressed: boolean; offered: boolean; offer: AdjustmentOfferView | undefined; onPress: () => void }) {
  const noteId = useId();
  return (
    <button type="button" className="small-button submission-drop__purpose" aria-label={label} aria-pressed={pressed} disabled={!offered} aria-disabled={!offered} aria-describedby={offer && noteId} onClick={onPress}>
      <span>{label}</span>
      {offer !== undefined && (
        <span id={noteId} className="submission-drop__reason">
          {offer.offered ? offer.text : offer.reason}
        </span>
      )}
    </button>
  );
}

export function SubmissionDrop({ schemeName, schemeId, caseId, onSubmission, onSample, convert, adjustment, renewal, jobs, onUnsent, needsClean = false }: SubmissionDropProps) {
  const { converting, refusal, mode, setMode, purpose, setPurpose: setChosen, adjustOffered, renewOffered, takeFiles, takeText } = useSubmissionDrop({ resetKey: schemeName, schemeId, caseId, onSubmission, convert, adjustment, renewal, jobs });
  const { over, zone } = useDropZone((files) => void takeFiles(files));
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  // A file is quick to add again, so only a text needs a question before a leave.
  const hasText = pasted.trim() !== "";
  useUnsent(converting || hasText, onUnsent, hasText ? 1 : 0);
  const modeName = useId();
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const pasteId = useId();

  function usePasted() {
    if (takeText(pasted)) setPasted("");
  }

  const zoneClass = ["submission-drop__zone import-drop", over && "submission-drop__zone--over", refusal && "submission-drop__zone--refused"]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="submission-drop">
      <div
        role="group"
        aria-label="Submission drop"
        className={zoneClass}
        {...zone}
      >
        <span className="import-drop__icon">
          <JobIcon name="page" size={32} />
        </span>
        <span className="submission-drop__title">{DROP_TEXT.title}</span>
        <p className="submission-drop__text">{DROP_TEXT.lead(schemeName)}</p>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button import-drop__button" disabled={converting} onClick={() => input.current?.click()}>
            Choose a file
          </button>
          <button
            type="button"
            className="small-button import-drop__button"
            aria-expanded={pasting}
            disabled={converting}
            onClick={() => setPasting((value) => !value)}
          >
            Paste text
          </button>
          {onSample && (
            <button type="button" className="small-button import-drop__button" onClick={onSample}>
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
        <p className="submission-drop__small">{DROP_TEXT.kindsShort}</p>
        <details className="submission-drop__more">
          <summary>{DROP_TEXT.kindsMore}</summary>
          <p className="submission-drop__small">{needsClean ? DROP_TEXT.kinds.replace(VISION, "") : DROP_TEXT.kinds}</p>
        </details>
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
        <CasePurposeButton label={DROP_TEXT.adjustment} pressed={purpose === "adjustment"} offered={adjustOffered} offer={adjustment} onPress={() => setChosen("adjustment")} />
        <CasePurposeButton label={DROP_TEXT.renewal} pressed={purpose === "renewal"} offered={renewOffered} offer={renewal} onPress={() => setChosen("renewal")} />
      </div>
      <p className="submission-drop__note">{DROP_TEXT.purposeNote}</p>
    </div>
  );
}
