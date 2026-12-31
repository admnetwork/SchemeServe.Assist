import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { DOCX_MIME, type DocxBlock } from "../../domain/office/docx";
import { bytesOf, fileDocument, markdownDocument } from "../../domain/office/file-document";
import { plainOf } from "../../domain/office/markdown";
import { documentBlocks, documentDocx, documentFileName, documentMarkdown, FAILED_TEXT, markOf, provePresentation, type Presentation as PresentationDocument } from "../../domain/synthetic/document";
import type { MadeSet } from "../../domain/synthetic/make-sets";
import type { WritingStyle } from "../../domain/synthetic/presentation";
import { isProven, type ProofState } from "../../domain/synthetic/proof";
import { downloadFile } from "../../jobs/download";
import type { UnitFailureKind } from "../../jobs/submission/mapping-run";
import { ViewButton } from "../parts/FileViewer";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import type { SectionState } from "./presentation-run";
import type { IngestTest } from "./useIngestScore";
import type { PresentationRun, Presentations } from "./usePresentation";

// The presentation of one answer set in the generator panel (slice 13 Task 38): the style, the progress of each section, the
// answers that failed the check, and the files.

const TEXT = {
  lead: "The model writes a broker presentation from these answers. Assist then checks that the text states each answer. The model does not get an answer that you typed, or one that can hold a password. Assist writes your own answers itself.",
  held: "Assist found each answer in the text.",
  failedMore: "You can still download it. The document and its file name say that it failed.",
  noText: "The model gave no text.",
  stopped: "You stopped the work. The sections that were done stay.",
  checking: "Assist is checking the text",
  notChecked: "Assist could not check the text because of an unexpected error, so there is no download. Write the presentation again.",
  test: "The test sends this text to the model as a submission, and compares the result with the known answers. It opens the review of the submission. An answer that you typed is not in the text for the model.",
  busy: "Assist writes one presentation at a time.",
} as const;

const STYLES: readonly { value: WritingStyle; label: string }[] = [
  { value: "tidy", label: "Tidy: full sentences and tables" },
  { value: "untidy", label: "Untidy: short notes in another order" },
];

const SECTION_TEXT: Readonly<Record<SectionState, string>> = {
  waiting: "Waiting",
  writing: "Writing",
  again: "Trying one more time",
  held: "Passed",
  failed: "Failed the check",
  stopped: "Stopped",
};

export const PROOF_TEXT: Readonly<Record<Exclude<ProofState, "held">, string>> = {
  missing: "The text does not have it.",
  wrong: "The text gives another value.",
  against: "Another part of the text goes against it.",
  unclear: "The text does not show which question it answers.",
  row: "The text does not show which row it belongs to.",
};

const FAILURE_TEXT: Readonly<Record<UnitFailureKind, string>> = {
  unavailable: "The model is not available.",
  "rate-limited": "The model has too many calls now.",
  "bad-reply": "Assist cannot read the reply of the model.",
  "too-large": "The section is too large for one call.",
  "session-ended": "Your session ended.",
  forbidden: "You are not allowed to use the model in Assist.",
  failed: "The call failed.",
};

export function Presentation({ set, presentations, test }: { set: MadeSet; presentations: Presentations; test: IngestTest }) {
  const id = useId();
  const [style, setStyle] = useState<WritingStyle>("tidy");
  const run = presentations.runs.get(set);
  const isWorking = run?.status === "working";
  const isBusy = presentations.isWorking && !isWorking;
  const title = useRef<HTMLHeadingElement>(null);
  const wasWorking = useRef(isWorking);
  // The stop button goes at the end of the work. When it had the focus, the focus goes to the title. It does not go to the
  // write button, because a second press of a key then starts a new run.
  useEffect(() => {
    if (wasWorking.current && !isWorking && document.activeElement === document.body) title.current?.focus({ preventScroll: true });
    wasWorking.current = isWorking;
  }, [isWorking]);
  return (
    <section className="synthetic__presentation" aria-labelledby={`${id}-title`}>
      <h4 ref={title} tabIndex={-1} id={`${id}-title`} className="synthetic__title">
        Presentation of answer set {set.number}
      </h4>
      <p className="synthetic__hint">{TEXT.lead}</p>
      <div className="export-row">
        <label htmlFor={`${id}-style`}>Style of answer set {set.number}</label>
        <select id={`${id}-style`} className="rules-filter__select" value={style} disabled={isWorking} onChange={(event) => setStyle(event.target.value as WritingStyle)}>
          {STYLES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {/* The write button stays in its place during the work, and "Stop" is another button. So two presses never do the opposite. */}
        <button type="button" className="small-button" disabled={isBusy} aria-disabled={isWorking || isBusy} onClick={() => !isWorking && presentations.write(set, style)}>
          Write the presentation of answer set {set.number}
        </button>
        {isWorking && (
          <button type="button" className="small-button" onClick={presentations.stop}>
            Stop the presentation of answer set {set.number}
          </button>
        )}
      </div>
      {isBusy && <p className="synthetic__hint">{TEXT.busy}</p>}
      {run !== undefined && <Run run={run} test={test} progress={presentations.progress} />}
    </section>
  );
}

function Run({ run, test, progress }: { run: PresentationRun; test: IngestTest } & Pick<Presentations, "progress">) {
  const { status, document, startedAt, proof } = run;
  const done = document.sections.filter(({ state }) => state === "held" || state === "failed").length;
  return (
    <>
      {status === "working" && <WorkingLine text={(atWork) => `Assist has ${done} of ${plural(document.sections.length, "section", "sections")}${atWork}`} progress={progress} stop="keeps" startedAt={startedAt} />}
      <ul className="synthetic__list" aria-label={`Sections of answer set ${document.setNumber}`}>
        {document.sections.map(({ title, state, failure }, index) => (
          <li key={index}>
            {title}: <span className={`synthetic__section--${state}`}>{SECTION_TEXT[state]}</span>
            {failure !== null && state === "failed" && <span> {FAILURE_TEXT[failure]}</span>}
          </li>
        ))}
      </ul>
      {status === "stopped" && <p className="compare__note">{TEXT.stopped}</p>}
      {status !== "working" && proof === "working" && <WorkingLine text={TEXT.checking} />}
      {status !== "working" && proof === "failed" && (
        <p role="alert" className="compare__status compare__status--failed">
          {TEXT.notChecked}
        </p>
      )}
      {status !== "working" && proof === "done" && (document.typed.length > 0 || document.sections.some(({ blocks }) => blocks !== null) ? <Result document={document} test={test} /> : status !== "stopped" && <p role="alert" className="compare__status compare__status--failed">{TEXT.noText}</p>)}
    </>
  );
}

function Result({ document, test }: { document: PresentationDocument; test: IngestTest }) {
  const hintId = useId();
  const [isShown, setIsShown] = useState(false);
  const proofs = useMemo(() => provePresentation(document), [document]);
  const items = new Map([...document.sections.flatMap((section) => section.items), ...document.typed].map((item) => [item.id, item]));
  const failed = proofs.flatMap(({ answers }) => answers.filter(({ state }) => state !== "held"));
  const extras = [...new Set(proofs.flatMap((proof) => proof.extras.map(({ text }) => text)))];
  const isWhole = proofs.every(isProven);
  const markdown = () => markdownDocument(documentFileName(document, "md"), documentMarkdown(document), "presentation");
  const save = (extension: "md" | "docx") => {
    if (extension === "docx") return downloadFile(documentFileName(document, extension), documentDocx(document), DOCX_MIME);
    const made = markdown();
    return downloadFile(made.name, bytesOf(made), made.type);
  };
  return (
    <>
      {isWhole ? (
        <p role="status" className="compare__status">
          {TEXT.held}
        </p>
      ) : (
        <p role="alert" className="compare__status compare__status--failed">
          {FAILED_TEXT} {TEXT.failedMore}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="synthetic__list" aria-label="Answers that failed the check">
          {failed.map(({ id, state }) => {
            const { label, row } = items.get(id)!;
            return (
              <li key={id}>
                <span>{row === null ? label : `${row.table} ${row.number}: ${label}`}</span> <span>{state === "held" ? "" : PROOF_TEXT[state]}</span>
              </li>
            );
          })}
        </ul>
      )}
      {extras.length > 0 && (
        <>
          <p>No answer gives these texts:</p>
          <ul className="synthetic__list" aria-label="Texts that no answer gives">
            {extras.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
      {document.withheld > 0 && <p className="synthetic__hint">The document leaves out {plural(document.withheld, "answer", "answers")} that can hold a password or a key.</p>}
      <div className="export-row">
        <button type="button" className="small-button" onClick={() => save("md")}>
          Download Markdown
        </button>
        <ViewButton label="View Markdown" file={markdown} />
        <button type="button" className="small-button" onClick={() => save("docx")}>
          Download DOCX
        </button>
        <ViewButton label="View DOCX" file={() => fileDocument({ name: documentFileName(document, "docx"), type: DOCX_MIME, content: documentDocx(document), place: "presentation" })} />
        <button type="button" className="small-button" aria-expanded={isShown} onClick={() => setIsShown(!isShown)}>
          {isShown ? "Hide the text" : "Show the text"}
        </button>
        {test.hidden === undefined && (
          <button type="button" className="small-button" disabled={test.off !== undefined} aria-describedby={hintId} onClick={() => test.start(document)}>
            Test the ingestion with this document
          </button>
        )}
      </div>
      <p id={hintId} className="synthetic__hint">{test.hidden ?? test.off ?? TEXT.test}</p>
      {isShown && (
        <div className="synthetic__document" role="group" aria-label={markOf(document)}>
          {documentBlocks(document).map((block, index) => (
            <Fragment key={index}>
              <Block block={block} />
            </Fragment>
          ))}
        </div>
      )}
    </>
  );
}

function Block({ block }: { block: DocxBlock }) {
  switch (block.kind) {
    case "heading":
      return block.level < 3 ? <h5>{plainOf(block.text)}</h5> : <h6>{plainOf(block.text)}</h6>;
    case "paragraph":
      return <p>{plainOf(block.text)}</p>;
    case "list":
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>{plainOf(item)}</li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="export-table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, index) => (
                  <th key={index} scope="col">
                    {plainOf(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, at) => (
                    <td key={at}>{plainOf(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "pageBreak":
      return null;
  }
}
