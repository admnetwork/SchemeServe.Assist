import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import type { PageRead } from "../../jobs/submission/page-vision-run";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { WorkingLine } from "../parts/WorkingLine";
import { pageName, pageReadCounts, pageReadLine, UNREAD_PAGES_TEXT, VISION_NOTE_TEXT } from "../../jobs/submission/vision-words";

// The build panel takes the line from here until its own split (slice 19 Task 15).
export { pageReadLine };

// The note of the pages of a PDF that Assist could not read (slice 5 Task 18b), before the decisions. The text has no
// facts from those pages, so they are not covered, as a page of a failed model call is not covered. Each line has the
// page number and a fixed reason. A reason can name a code point and a font name from the file, cut to 40 letters,
// digits, spaces, commas, plus signs, and hyphens (safeFontName in pdf-glyphs.ts). It never holds text of a page.
// Slice 5 Task 18c (Nic's decision 4 of 2026-11-28): with reads, the note shows the progress of each page that goes to
// the vision model: waiting, reading, read, read and not checked, or still not read with the reason. Each text is fixed.
// Task 18g: in a bundle, each line names the file of the page, as "claims-statement.pdf page 2", and the lead names the
// PDF files.

function VisionNote({ reads, progress, onSkip }: { reads: readonly PageRead[]; progress?: ModelProgress; onSkip?: () => void }) {
  const { open, notRead, read, files } = pageReadCounts(reads);
  const busy = open > 0;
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
