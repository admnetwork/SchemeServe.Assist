import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { VISION_CALL_LIMIT_MS, type PageRead, type UncheckedReason, type VisionFailure } from "./page-vision-run";
import { WorkingLine } from "../parts/WorkingLine";

// The note of the pages of a PDF that Assist could not read (slice 5 Task 18b), before the decisions. The text has no
// facts from those pages, so they are not covered, as a page of a failed model call is not covered. Each line has the
// page number and a fixed reason. A reason can name a code point and a font name from the file, cut to 40 letters,
// digits, spaces, commas, plus signs, and hyphens (safeFontName in pdf-glyphs.ts). It never holds text of a page.
// Slice 5 Task 18c (Nic's decision 4 of 2026-11-28): with reads, the note shows the progress of each page that goes to
// the vision model: waiting, reading, read, read and not checked, or still not read with the reason. Each text is fixed.

export const UNREAD_PAGES_TEXT = {
  list: "Pages not read",
  lead: (count: number) =>
    count === 1
      ? "Assist could not read 1 page of the PDF, so its facts are not covered. Answer its questions in the decisions, or paste its text."
      : `Assist could not read ${count} pages of the PDF, so their facts are not covered. Answer their questions in the decisions, or paste their text.`,
} as const;

const FAILURE_TEXT: Readonly<Record<Exclude<VisionFailure, "box-check">, string>> = {
  "timed-out": `The vision model gave no reply in ${VISION_CALL_LIMIT_MS / 1000} s.`,
  render: "Assist could not make an image of the page.",
  "image-too-large": "The image of the page is too large to send.",
  failed: "The model call failed.",
  "rate-limited": "The model has too many requests now.",
  unreadable: "The reply of the vision model is not readable.",
  "too-long": "Its text would take the submission past the character limit.",
  "session-ended": "Your session ended.",
  forbidden: "Assist is not allowed to send the page.",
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
  reading: (count: number) =>
    `Assist could not read ${count === 1 ? "1 page" : `${count} pages`} of the PDF from its text. The vision model reads an image of each one, at most 2 at a time. The mapping starts when each page is done.`,
  done: (notRead: number, read: number) => {
    const vision = `The vision model read ${read === 1 ? "1 page" : `${read} pages`} from an image. Check the facts of those pages in the review.`;
    if (notRead === 0) return vision;
    const lead = UNREAD_PAGES_TEXT.lead(notRead);
    return read === 0 ? lead : `${lead} ${vision}`;
  },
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

function lineOf(read: PageRead): string {
  switch (read.status) {
    case "waiting":
      return `Page ${read.page}: ${read.detail} ${VISION_NOTE_TEXT.waiting}`;
    case "reading":
      return `Page ${read.page}: ${read.detail} ${VISION_NOTE_TEXT.inProgress}`;
    case "read":
      return `Page ${read.page}: ${VISION_NOTE_TEXT.read}`;
    case "unchecked":
      return `Page ${read.page}: ${VISION_NOTE_TEXT.unchecked[read.unchecked ?? "no-text"]}`;
    case "not-read":
      return `Page ${read.page}: ${read.detail} ${VISION_NOTE_TEXT.notRead(failureText(read))}`;
  }
}

function VisionNote({ reads }: { reads: readonly PageRead[] }) {
  const busy = reads.some((read) => read.status === "waiting" || read.status === "reading");
  const notRead = reads.filter((read) => read.status === "not-read").length;
  const read = reads.length - notRead;
  return (
    <div className="mapping-run__notes">
      {busy ? (
        <WorkingLine text={VISION_NOTE_TEXT.reading(reads.length)} className="proposal-part__text" />
      ) : notRead > 0 ? (
        <p className="error" role="alert">
          {VISION_NOTE_TEXT.done(notRead, read)}
        </p>
      ) : (
        <p className="proposal-part__text">{VISION_NOTE_TEXT.done(0, read)}</p>
      )}
      <ul className="mapping-run__list" aria-label={UNREAD_PAGES_TEXT.list}>
        {reads.map((item) => (
          <li
            key={item.page}
            className={item.status === "not-read" ? "mapping-run__page mapping-run__page--missing" : "mapping-run__page"}
          >
            {lineOf(item)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UnreadPagesNote({ pages, reads }: { pages: readonly UnreadPage[] | undefined; reads?: readonly PageRead[] }) {
  if (reads !== undefined && reads.length > 0) return <VisionNote reads={reads} />;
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
