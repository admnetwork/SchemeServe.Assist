import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { CONVERT_MIME } from "../../domain/ingest/submission";
import { textDocument } from "../../domain/office/file-document";
import { documentParts, findPersonal, imageCount, isListWhole, isShortList, lineRanges, stretchesOf, type Stretch } from "../../domain/privacy/find";
import type { CleanCopy } from "../../domain/privacy/replace";
import type { UnitFailureKind } from "../../jobs/submission/mapping-run";
import { CONVERT_REFUSAL } from "../../jobs/submission/drop-words";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { BUILD_TEXT } from "../../jobs/build/build-words";
import { EnvTag } from "../EnvTag";
import { JobIcon } from "../icons";
import { FILE_VIEWER_TEXT, ViewButton, type UseEdits } from "../parts/FileViewer";
import { dropQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { PanelHeader } from "../parts/PanelHeader";
import { useDropZone } from "../parts/useDropZone";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import type { PartProgress } from "./personal-run";
import { CleanCopyReview, SEND_AGAIN } from "./CleanCopyReview";
import { useCleanCopy, type CleanCopyState } from "./useCleanCopy";
import { useFindPersonal, type DocumentRefusal, type PersonalDocument, type PersonalRun } from "./useFindPersonal";

// The panel "Sanitise data" (slice 13 Task 42). The person gives a document, reads that its original text goes to the
// model, and starts the search. The result never says that Assist found each value, because code cannot prove that.

const TEXT = {
  drop: "Drop a document here",
  lead: "Assist lists the names, companies, addresses, and numbers in a document that identify someone. It changes nothing in the document. Then it makes a clean copy with made-up values, and you review it.",
  kinds: "A .txt, .md, .pdf, or .docx file. A PDF does not leave the browser. A DOCX file goes to the Assist Worker when you choose or drop it. The Worker converts it to text and keeps no copy. Assist reads no images: it does not see the text in a picture or in a scan.",
  sends: "The original text goes to the model, with each name and each number in it. Assist hides nothing in this step, because the model must see a name to list it.",
  keeps: "Assist keeps the text and the list in this page only. They go when you remove the document or leave this panel.",
  canMiss: "Assist reads no images. Assist can miss a value. Read the document yourself before you share it.",
  notWhole: "The list is not whole. Look at",
  nothingListed: "A document can hold words that tell the model to list nothing or very little. Read these lines with care.",
  refused: "The model gave these quotes, but the text does not have them. Look for a similar value in the document.",
  slow: "One part can take several minutes, also a short one. If its call fails, Assist sends the part one more time.",
  stopped: "You stopped the search. The answers that came are in the list.",
} as const;

const REFUSAL_TEXT = {
  kind: "Assist cannot read this kind of file here. Use a .txt, .md, .pdf, or .docx file, or paste the text.",
  empty: "The document has no text.",
  "too-long": "The document has more than 200,000 characters.",
  unreadable: "Assist could not read the file.",
} as const;
const refusalText = (refusal: DocumentRefusal) => (typeof refusal === "string" ? REFUSAL_TEXT[refusal] : CONVERT_REFUSAL[refusal.convert]);

const FAILURE_TEXT: Readonly<Record<UnitFailureKind, string>> = {
  unavailable: "The model was not available, or it took too long.",
  "rate-limited": "The model had too many calls.",
  "bad-reply": "Assist could not read the reply of the model.",
  "too-large": "The part is too large for one call.",
  "session-ended": "Your session ended.",
  forbidden: "You are not allowed to use the model in Assist.",
  failed: "The call failed.",
};

const linesOf = ({ number, fromLine, toLine }: PartProgress) => `${number} (lines ${fromLine} to ${toLine})`;

const stretchLines = (stretches: readonly Stretch[]) => listOf(lineRanges(stretches).map(({ fromLine, toLine }) => `lines ${fromLine} to ${toLine}`));

// Two fast presses must not do two actions, because one of them sends the original text. So a press does nothing for this time
// after the buttons changed. "Stop" has no such time: it must always work at once, and a second press on it finds no button.
// A test can set another time and another clock.
export const pressGuard = { ms: 600, now: () => performance.now() };

// "the parts, the quotes, and the note about the images"
const listOf = (all: readonly string[]) => new Intl.ListFormat("en-GB").format(all);

type Props = { session: Session; fetch: FetchLike; onSessionEnded: () => void; onUnsent?: ReportUnsent };

export function FindPersonal({ session, fetch, onSessionEnded, onUnsent }: Props) {
  const { document, run, progress, isReading, refusal, usePasted, useFile, find, stop, remove, takeEdits } = useFindPersonal({ session, fetch, onSessionEnded });
  const [pasted, setPasted] = useState("");
  // True after the download of the clean copy, until the person changes a decision.
  const [isDownloaded, setIsDownloaded] = useState(false);
  const leaving = useLeave();
  const [firstOnly, setFirstOnly] = useState(false);
  // One document at a time, as with the file button.
  const takeFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (isReading || file === undefined) return;
    setFirstOnly(files!.length > 1);
    void useFile(file);
  };
  const { over, zone } = useDropZone(takeFiles);
  const input = useRef<HTMLInputElement>(null);
  const hasList = run !== null && (run.status === "working" || run.parts.some(({ state }) => state === "answered"));
  // Before a search, a file is quick to add again. A text of the person is not.
  // Edits of the file viewer count as a text that the person typed (slice 19 Task 26).
  const isEdited = document?.isEdited === true;
  const hasText = isEdited || pasted.trim() !== "" || document?.input.browserInputKind === "pasted";
  useUnsent(document !== null || isReading || pasted.trim() !== "", onUnsent, (hasText || hasList) && !isDownloaded ? 1 : 0);
  const askRemove = () => leaving.ask(dropQuestion("remove", { personal: (hasList || isEdited) && !isDownloaded }), remove);
  // The unread pages of a PDF have places in its text, so an edit of that text stays in the viewer.
  const edits: UseEdits | undefined =
    document === null || document.unread.length > 0
      ? undefined
      : {
          use: ({ content }) => {
            const reason = takeEdits(content as string);
            return reason && refusalText(reason);
          },
          question: () => dropQuestion("replace", { personal: hasList && !isDownloaded }),
        };
  const id = useId();
  const line = useRef<HTMLParagraphElement>(null);
  return (
    <article className="proposal export-panel personal" data-clarity-mask="true">
      <PanelHeader>
        <h1 id={`${id}-title`} className="proposal__title" tabIndex={-1}>
          Sanitise data
        </h1>
        <EnvTag environment={session.identity.environment} />
      </PanelHeader>
      <p className="compare__lead">{TEXT.lead}</p>
      {document === null ? (
        <>
          <div
            role="group"
            aria-label="Document drop"
            className={["submission-drop__zone import-drop", over && "submission-drop__zone--over", refusal !== null && "submission-drop__zone--refused"].filter(Boolean).join(" ")}
            {...zone}
          >
            <span className="import-drop__icon">
              <JobIcon name="page" size={32} />
            </span>
            <span className="submission-drop__title">{TEXT.drop}</span>
            <div className="submission-drop__buttons">
              <button type="button" className="small-button import-drop__button" disabled={isReading} aria-describedby={`${id}-kinds`} onClick={() => input.current?.click()}>
                Choose a file
              </button>
            </div>
            <label htmlFor={`${id}-file`} className="visually-hidden">
              Document file
            </label>
            <input
              id={`${id}-file`}
              ref={input}
              type="file"
              accept={`.txt,.md,.pdf,.docx,text/plain,text/markdown,${CONVERT_MIME.pdf},${CONVERT_MIME.docx}`}
              aria-describedby={`${id}-kinds`}
              disabled={isReading}
              hidden
              onChange={(event) => {
                takeFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <p id={`${id}-kinds`} className="submission-drop__small">{TEXT.kinds}</p>
            {isReading && <WorkingLine text="Assist is reading the file" />}
            {refusal !== null && (
              <p role="alert" className="error">
                {refusalText(refusal)}
              </p>
            )}
          </div>
          <section className="export-card" aria-labelledby={`${id}-title`}>
            <label htmlFor={`${id}-text`}>Text of the document</label>
            <textarea id={`${id}-text`} className="synthetic__text" rows={8} value={pasted} disabled={isReading} onChange={(event) => setPasted(event.target.value)} />
            <div className="export-row">
              <button
                type="button"
                className="primary-button primary-button--small"
                disabled={isReading || pasted.trim() === ""}
                onClick={() => {
                  setFirstOnly(false);
                  usePasted(pasted);
                  setPasted("");
                }}
              >
                Use this text
              </button>
            </div>
          </section>
        </>
      ) : (
        <section className="export-card" aria-labelledby={`${id}-title`}>
          {firstOnly && <p className="compare__note">{BUILD_TEXT.firstOnly}</p>}
          <Search document={document} run={run} progress={progress} onFind={find} onStop={stop} onRemove={askRemove} edits={edits} line={line} />
          {/* The decisions are about one text, so an edited text starts with none. */}
          <Found key={document.text} document={document} run={run} line={line} onDownloaded={setIsDownloaded} />
        </section>
      )}
      <LeaveBox leaving={leaving} />
    </article>
  );
}

type SearchProps = { document: PersonalDocument; run: PersonalRun | null; progress?: ModelProgress; onFind: () => void; onStop: () => void; onRemove?: () => void; edits?: UseEdits; line: RefObject<HTMLParagraphElement> };

export function Search({ document, run, progress, onFind, onStop, onRemove, edits, line }: SearchProps) {
  const isWorking = run?.status === "working";
  const count = useMemo(() => run?.parts.length ?? documentParts(document.text).length, [run, document]);
  const answered = run?.parts.filter(({ state }) => state === "answered").length ?? 0;
  const isOpen = run === null || answered < count;
  const changedAt = useRef(0);
  const hasFocus = useRef(false);
  useLayoutEffect(() => {
    changedAt.current = pressGuard.now();
  }, [isWorking, document]);
  useEffect(() => {
    // The button with the focus can go at the end of the run. The focus then goes to the result.
    if (!isWorking && hasFocus.current && window.document.activeElement === window.document.body) line.current?.focus();
  }, [isWorking, line]);
  const guarded = (action: () => void) => () => {
    if (pressGuard.now() - changedAt.current >= pressGuard.ms) action();
  };
  return (
    <>
      <p>
        {document.name}, {plural(document.characters, "character", "characters")}. Assist sends it in {plural(count, "part", "parts")}.
      </p>
      {isOpen && (
        <p>
          <strong>{TEXT.sends}</strong>
        </p>
      )}
      <p className="synthetic__hint">{TEXT.keeps}</p>
      <div className="export-row" onFocus={() => (hasFocus.current = true)} onBlur={() => (hasFocus.current = false)}>
        {/* The button stays in its place during the run, and "Stop" is another button. So two presses never do the opposite. */}
        {(isOpen || isWorking) && (
          <button key="send" type="button" className="primary-button primary-button--small" aria-disabled={isWorking} onClick={guarded(() => !isWorking && onFind())}>
            {run === null || (isWorking && !run.isAgain) ? "Send the original text and find" : SEND_AGAIN}
          </button>
        )}
        {isWorking && (
          <button key="stop" type="button" className="small-button" onClick={onStop}>
            Stop
          </button>
        )}
        {onRemove !== undefined && (
          <button key="remove" type="button" className="small-button" onClick={guarded(onRemove)}>
            Remove the document
          </button>
        )}
        <ViewButton label={`${FILE_VIEWER_TEXT.view} ${document.name}`} file={() => textDocument(document.name, document.text, "personal-document")} edits={edits} />
      </div>
      {isWorking && <WorkingLine text={(atWork) => `Assist has the answer for ${answered} of ${plural(count, "part", "parts")}${atWork}`} progress={progress} stop="keeps" startedAt={run.startedAt} />}
      {isWorking && <p className="synthetic__hint">{TEXT.slow}</p>}
    </>
  );
}

// It stays while the document stays, so a second search of the open parts keeps the choices of the person.
// onUse takes the copy that the person signed off. onDownloaded is told if a file has each decision of the person.
export function Found({ document, run, line, onUse, onDownloaded }: { document: PersonalDocument; run: PersonalRun | null; line: RefObject<HTMLParagraphElement>; onUse?: (copy: CleanCopy) => void; onDownloaded?: (isDownloaded: boolean) => void }) {
  const review = useCleanCopy(run !== null && run.parts.every(({ state }) => state === "answered"));
  useUnsent(review.isDownloaded, onDownloaded);
  return run === null || run.status === "working" ? null : <Result document={document} run={run} line={line} review={review} onUse={onUse} />;
}

type ResultProps = { document: PersonalDocument; run: PersonalRun; line: RefObject<HTMLParagraphElement>; review: CleanCopyState; onUse?: (copy: CleanCopy) => void };

function Result({ document, run, line, review, onUse }: ResultProps) {
  const id = useId();
  const { values, refused, listed } = useMemo(() => findPersonal(document.text, run.parts.flatMap(({ items }) => items ?? [])), [document, run]);
  const open = run.parts.filter(({ state }) => state !== "answered");
  const stretches = useMemo(() => stretchesOf(document.text, run.parts.filter(({ state }) => state === "answered"), listed), [document, run, listed]);
  const empty = stretches.filter((one) => one.listed === 0);
  const short = stretches.filter((one) => one.listed > 0 && isShortList(one.characters, one.listed));
  const images = useMemo(() => imageCount(document.text), [document]);
  const isWhole = isListWhole({ answered: run.parts.map(({ state }) => state === "answered"), refused: refused.length, unread: document.unread.length, images });
  const reasons = [open.length > 0 && "the parts", refused.length > 0 && "the quotes", document.unread.length > 0 && "the note about the pages", images > 0 && "the note about the images"].filter((one) => one !== false);
  return (
    <>
      {run.status === "stopped" && <p className="compare__note">{TEXT.stopped}</p>}
      {isWhole ? (
        <p ref={line} tabIndex={-1} role="status" className="compare__status">
          The model answered for {run.parts.length === 1 ? "the one part" : `each of the ${run.parts.length} parts`}. {TEXT.canMiss}
        </p>
      ) : (
        <p ref={line} tabIndex={-1} role="alert" className="compare__status compare__status--failed">
          {TEXT.notWhole} {listOf(reasons)} below. {TEXT.canMiss}
        </p>
      )}
      {open.length > 0 && (
        <>
          <h3 id={`${id}-open`} className="synthetic__label">Parts not checked</h3>
          <ul aria-labelledby={`${id}-open`} className="synthetic__list">
            {open.map((part) => (
              <li key={part.number}>
                Part {linesOf(part)}. {part.failure === null ? "The search stopped before the answer." : FAILURE_TEXT[part.failure]}
              </li>
            ))}
          </ul>
        </>
      )}
      {document.unread.length > 0 && <p className="compare__note">Assist could not read {plural(document.unread.length, "page", "pages")}: {document.unread.map(({ page }) => page).join(", ")}. The list has nothing from there.</p>}
      {images > 0 && <p className="compare__note">The text has the mark of {plural(images, "image", "images")}. Assist did not read {images === 1 ? "it" : "them"}, so the list has nothing from there.</p>}
      {empty.length > 0 && (
        <p className="compare__note">
          <span>
            The model listed nothing in {stretchLines(empty)}.
          </span>{" "}
          <span>{TEXT.nothingListed}</span>
        </p>
      )}
      {short.length > 0 && (
        <p className="compare__note">
          <span>
            The model listed very few values in {stretchLines(short)}.
          </span>{" "}
          <span>{TEXT.nothingListed}</span>
        </p>
      )}
      {refused.length > 0 && (
        <>
          <h3 id={`${id}-refused`} className="synthetic__label">Quotes that are not in the text</h3>
          <p className="synthetic__hint">{TEXT.refused}</p>
          <ul aria-labelledby={`${id}-refused`} className="synthetic__list">
            {refused.map(({ kind, quote }) => (
              <li key={quote}>
                {kind}: {quote}
              </li>
            ))}
          </ul>
        </>
      )}
      <CleanCopyReview document={document} found={values} review={review} open={{ parts: open.map(linesOf), quotes: refused.map(({ quote }) => quote), images }} onUse={onUse} />
    </>
  );
}
