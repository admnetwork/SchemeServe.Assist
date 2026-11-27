import type { UnreadPage } from "../../domain/ingest/pdf-layout";

// The note of the pages of a PDF that Assist could not read (slice 5 Task 18b), before the decisions. The text has no
// facts from those pages, so they are not covered, as a page of a failed model call is not covered. Each line has the
// page number and a fixed reason. A reason can name a code point and a font name from the file, cut to 40 letters,
// digits, spaces, commas, plus signs, and hyphens (safeFontName in pdf-glyphs.ts). It never holds text of a page.

export const UNREAD_PAGES_TEXT = {
  list: "Pages not read",
  lead: (count: number) =>
    count === 1
      ? "Assist could not read 1 page of the PDF, so its facts are not covered. Answer its questions in the decisions, or paste its text."
      : `Assist could not read ${count} pages of the PDF, so their facts are not covered. Answer their questions in the decisions, or paste their text.`,
} as const;

export function UnreadPagesNote({ pages }: { pages: readonly UnreadPage[] | undefined }) {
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
