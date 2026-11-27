import { useId, useRef, useState, type DragEvent } from "react";
import {
  pastedSubmission,
  readSubmission,
  SUBMISSION_MAX_CHARACTERS,
  submissionKind,
  tooLargeToRead,
  type Submission,
  type SubmissionRefusal,
} from "../../domain/ingest/submission";

// The submission drop, artboard S01, with the build rules of design/README.md: the character limit, .txt and .md only
// in phase 1, one submission at a time, and both conditions of a renewal. Phase 1 takes new business only.
// The text goes to onSubmission and stays in React state. Nothing here logs or stores it.
// Slice 5 Task 11: by default the submission goes to the model, which maps it for the facts review. The person can pick
// the manual form instead, with no model call.

const LIMIT = SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB");

export const DROP_TEXT = {
  title: "Drop a submission here, or paste its text",
  lead: (scheme: string) =>
    `The model maps it to the questions of ${scheme}. Assist then shows the facts and each decision for you. Nothing is written until you press Confirm in part 3.`,
  how: "How Assist reads the submission",
  byModel: "Map it with the model",
  byHand: "Answer the required questions by hand",
  byHandNote: "By hand, no model reads the submission. Assist shows each required question that has no answer.",
  kinds: `Text or Markdown, .txt or .md. One file, up to ${LIMIT} characters. PDF and DOCX come in a later phase.`,
  purpose: "What the submission is for",
  newBusiness: "New business",
  adjustment: "Adjustment: open an On Cover case first",
  renewal: "Renewal: open an On Cover case on a renewable scheme first",
  purposeNote: "This phase takes new business only. A submission makes a new business quote, with no case open.",
  oneAtATime: "Drop one submission at a time.",
  unreadable: "Assist could not read the file.",
  sample: "Use the sample submission",
  sampleNote: "The sample opens the facts review on a fixed sample mapping, with no model call. Its questions are those of scheme 71616.",
} as const;

const REFUSAL: Record<SubmissionRefusal, string> = {
  kind: "Assist cannot read this kind of file. Use a .txt or .md file, or paste the text.",
  empty: "The submission has no text.",
  "too-long": `The submission has more than ${LIMIT} characters.`,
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

export type SubmissionDropProps = {
  schemeName: string;
  onSubmission: (submission: Submission, mode: ReadMode) => void;
  // Opens the facts review on the sample mapping (slice 5 Task 10), with no model call.
  // Not on live: each check on live saves a copy, and the sample is made-up data.
  onSample?: () => void;
};

export function SubmissionDrop({ schemeName, onSubmission, onSample }: SubmissionDropProps) {
  const [over, setOver] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [mode, setMode] = useState<ReadMode>("model");
  const modeName = useId();
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const pasteId = useId();

  async function takeFiles(files: FileList | readonly File[] | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    if (list.length > 1) return setRefusal(DROP_TEXT.oneAtATime);
    const file = list[0];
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
    onSubmission(result.submission, mode);
  }

  function usePasted() {
    const result = pastedSubmission(pasted);
    if (!result.ok) return setRefusal(REFUSAL[result.reason]);
    setRefusal(null);
    setPasted("");
    onSubmission(result.submission, mode);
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
          <button type="button" className="small-button" onClick={() => input.current?.click()}>
            Choose a file
          </button>
          <button type="button" className="small-button" aria-expanded={pasting} onClick={() => setPasting((value) => !value)}>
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
          accept=".txt,.md,text/plain,text/markdown"
          hidden
          onChange={(event) => {
            const files = event.target.files;
            void takeFiles(files).finally(() => {
              if (input.current) input.current.value = "";
            });
          }}
        />
        <p className="submission-drop__small">{DROP_TEXT.kinds}</p>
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
          <button type="button" className="primary-button primary-button--small" onClick={usePasted}>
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
        <button type="button" className="small-button submission-drop__purpose" aria-pressed="true">
          {DROP_TEXT.newBusiness}
        </button>
        <button type="button" className="small-button submission-drop__purpose" disabled aria-disabled="true">
          {DROP_TEXT.adjustment}
        </button>
        <button type="button" className="small-button submission-drop__purpose" disabled aria-disabled="true">
          {DROP_TEXT.renewal}
        </button>
      </div>
      <p className="submission-drop__text">{DROP_TEXT.purposeNote}</p>
    </div>
  );
}
