import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import type { PageRead, UncheckedReason, VisionFailure } from "../../jobs/submission/page-vision-run";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { WorkingLine } from "../parts/WorkingLine";

// The note of the pages of a PDF that Assist could not read (slice 5 Task 18b), before the decisions. The text has no
// facts from those pages, so they are not covered, as a page of a failed model call is not covered. Each line has the
// page number and a fixed reason. A reason can name a code point and a font name from the file, cut to 40 letters,
// digits, spaces, commas, plus signs, and hyphens (safeFontName in pdf-glyphs.ts). It never holds text of a page.
// Slice 5 Task 18c (Nic's decision 4 of 2026-11-28): with reads, the note shows the progress of each page that goes to
// the vision model: waiting, reading, read, read and not checked, or still not read with the reason. Each text is fixed.
// Task 18g: in a bundle, each line names the file of the page, as "claims-statement.pdf page 2", and the lead names the
// PDF files.

function pdfs(files: boolean): string {
  return files ? "the PDF files" : "the PDF";
}

export const UNREAD_PAGES_TEXT = {
  list: "Pages not read",
  lead: (count: number, files = false) =>
    count === 1
      ? `Assist could not read 1 page of ${pdfs(files)}, so its facts are not covered. Answer its questions in the decisions, or paste its text.`
      : `Assist could not read ${count} pages of ${pdfs(files)}, so their facts are not covered. Answer their questions in the decisions, or paste their text.`,
} as const;

const FAILURE_TEXT: Readonly<Record<Exclude<VisionFailure, "box-check">, string>> = {
  render: "Assist could not make an image of the page.",
  "image-too-large": "The image of the page is too large to send.",
  failed: "The model call failed.",
  "rate-limited": "The model has too many requests now.",
  unreadable: "The reply of the vision model is not readable.",
  "too-long": "Its text would take the submission past the character limit.",
  "session-ended": "Your session ended.",
  forbidden: "Assist is not allowed to send the page.",
  "no-page-text": "The vision model gave no text for the page.",
  skipped: "You went on without it.",
  "file-header": "Its text holds a line that looks like the header of a file of the bundle.",
};

function words(count: number): string {
  return `${count} option ${count === 1 ? "word" : "words"}`;
}

// The text of a failed box check, from its counts and order.
function boxCheckText(read: PageRead): string {
  const missing = read.missing ?? 0;
  const wrong = read.wrong ?? 0;
  const extra = read.extra ?? 0;
  if (read.order === true) return "The reply gives the option words in another order than the text layer.";
  if (extra > 0 && missing === 0 && wrong === 0) return `The reply has a box mark for ${words(extra)} more than the text layer.`;
  if (wrong === 0 && extra === 0) return `The reply has no box mark for ${words(missing)} of the text layer.`;
  if (missing === 0 && extra === 0) return `The reply gives another box state than the text layer for ${words(wrong)}.`;
  const parts = [
    ...(missing > 0 ? [`has no box mark for ${words(missing)}`] : []),
    ...(extra > 0 ? [`has a box mark for ${words(extra)} more than the text layer`] : []),
    ...(wrong > 0 ? [`gives another box state than the text layer for ${words(wrong)}`] : []),
  ];
  return `The reply ${parts.join(", and ")}.`;
}

function failureText(read: PageRead): string {
  if (read.failure === "box-check") return boxCheckText(read);
  return FAILURE_TEXT[read.failure ?? "failed"];
}

function lowerFirst(text: string): string {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

export const VISION_NOTE_TEXT = {
  reading: (count: number, files = false) =>
    `Assist could not read ${count === 1 ? "1 page" : `${count} pages`} of ${pdfs(files)} from ${files ? "their" : "its"} text. The vision model reads an image of each one, at most 2 at a time. The mapping starts when each page is done.`,
  done: (notRead: number, read: number, files = false) => {
    const vision = `The vision model read ${read === 1 ? "1 page" : `${read} pages`} from an image. Check the facts of those pages in the review.`;
    if (notRead === 0) return vision;
    const lead = UNREAD_PAGES_TEXT.lead(notRead, files);
    return read === 0 ? lead : `${lead} ${vision}`;
  },
  skip: (count: number) => `Go on without the open ${count === 1 ? "page" : "pages"}`,
  waiting: "The page waits for the vision model.",
  inProgress: "The vision model reads an image of the page.",
  // Nic's decision of 2026-11-28: each text says exactly what code checked.
  // Code checks only the boxes that are glyphs of the text layer (review O-a of 2026-11-28).
  read: "read by the vision model from an image. Assist checked the word, the state, and the order of each tick box of the text layer. It cannot see a box drawn as a shape.",
  unchecked: {
    "no-text": "read by the vision model from an image. Assist could not check it, because the page has no text layer.",
    "no-option": "read by the vision model from an image. Assist could not check it, because the text layer gives no tick box with an option word.",
    partial:
      "read by the vision model from an image. Assist checked the option words that it found, but not every tick box, because the text layer does not give the state or the option of each box.",
  } satisfies Record<UncheckedReason, string>,
  notRead: (reason: string) => `The vision model did not read it: ${lowerFirst(reason)}`,
} as const;

// The name of a page: "Page 2" for a single PDF, "claims-statement.pdf page 2" for a PDF of a bundle (Task 18g).
function pageName(read: PageRead): string {
  return read.file === undefined ? `Page ${read.page}` : `${read.file} page ${read.page}`;
}

export function pageReadLine(read: PageRead): string {
  const page = pageName(read);
  switch (read.status) {
    case "waiting":
      return `${page}: ${read.detail} ${VISION_NOTE_TEXT.waiting}`;
    case "reading":
      return `${page}: ${read.detail} ${VISION_NOTE_TEXT.inProgress}`;
    case "read":
      return `${page}: ${VISION_NOTE_TEXT.read}`;
    case "unchecked":
      return `${page}: ${VISION_NOTE_TEXT.unchecked[read.unchecked ?? "no-text"]}`;
    case "not-read":
      return `${page}: ${read.detail} ${VISION_NOTE_TEXT.notRead(failureText(read))}`;
  }
}

function VisionNote({ reads, progress, onSkip }: { reads: readonly PageRead[]; progress?: ModelProgress; onSkip?: () => void }) {
  const open = reads.filter((read) => read.status === "waiting" || read.status === "reading").length;
  const busy = open > 0;
  const notRead = reads.filter((read) => read.status === "not-read").length;
  const read = reads.length - notRead;
  const files = reads.some((item) => item.file !== undefined);
  return (
    <div className="mapping-run__notes">
      {busy ? (
        <WorkingLine text={VISION_NOTE_TEXT.reading(reads.length, files)} progress={progress} className="proposal-part__text" />
      ) : notRead > 0 ? (
        <p className="error" role="alert">
          {VISION_NOTE_TEXT.done(notRead, read, files)}
        </p>
      ) : (
        <p className="proposal-part__text">{VISION_NOTE_TEXT.done(0, read, files)}</p>
      )}
      <ul className="mapping-run__list" aria-label={UNREAD_PAGES_TEXT.list}>
        {reads.map((item, index) => (
          <li
            key={`${index}-${pageName(item)}`}
            className={item.status === "not-read" ? "mapping-run__page mapping-run__page--missing" : "mapping-run__page"}
          >
            {pageReadLine(item)}
          </li>
        ))}
      </ul>
      {busy && onSkip !== undefined && (
        <button type="button" className="small-button" onClick={onSkip}>
          {VISION_NOTE_TEXT.skip(open)}
        </button>
      )}
    </div>
  );
}

// onSkip goes on without the pages that have no result yet. progress is the act calls of the job (slice 11 Task 38).
export function UnreadPagesNote({ pages, reads, progress, onSkip }: { pages: readonly UnreadPage[] | undefined; reads?: readonly PageRead[]; progress?: ModelProgress; onSkip?: () => void }) {
  if (reads !== undefined && reads.length > 0) return <VisionNote reads={reads} progress={progress} onSkip={onSkip} />;
  if (pages === undefined || pages.length === 0) return null;
  return (
    <div className="mapping-run__notes">
      <p className="error" role="alert">
        {UNREAD_PAGES_TEXT.lead(pages.length)}
      </p>
      <ul className="mapping-run__list" aria-label={UNREAD_PAGES_TEXT.list}>
        {pages.map((page) => (
          <li key={page.page} className="mapping-run__page mapping-run__page--missing">{`Page ${page.page}: ${page.detail}`}</li>
        ))}
      </ul>
    </div>
  );
}
