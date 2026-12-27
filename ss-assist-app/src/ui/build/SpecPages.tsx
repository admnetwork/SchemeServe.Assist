import { useEffect, useId, useRef } from "react";
import { pageReadLine } from "../ingest/UnreadPagesNote";
import type { ModelProgress } from "../parts/model-progress";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { hasOtherText, type SpecPagesState } from "./spec-pages";

// The step between a PDF specification and its page plan, when code could not read each page (slice 11 Task 35, Part D). Assist never goes on
// without a page before the person says so.

const pagesOf = (count: number) => plural(count, "page", "pages");

export const SPEC_PAGES_TEXT = {
  title: "Pages that Assist could not read",
  lead: (file: string, count: number) => `Assist could not read ${pagesOf(count)} of "${file}", so the build cannot use ${count === 1 ? "its" : "their"} text yet. A page can be a picture, such as a scan.`,
  note: "The model can read a picture of each page, at most 2 at a time. The pictures go to the model only when you start this step. Compare the text with the pages after it.",
  list: "Pages with no text yet",
  read: (count: number) => `Read ${pagesOf(count)} from ${count === 1 ? "a picture" : "pictures"}`,
  reading: (count: number) => `The model reads ${pagesOf(count)} from ${count === 1 ? "a picture" : "pictures"}`,
  notRead: (count: number) => `${pagesOf(count)} still ${count === 1 ? "has" : "have"} no text. If you go on, the build does not have what ${count === 1 ? "it says" : "they say"}.`,
  noText: "Assist has no text of this file, so it cannot make a build. Read the pages again, or load the specification as a .docx or .txt file.",
  again: (count: number) => `Read ${pagesOf(count)} again`,
  goOn: (count: number) => `Go on without ${pagesOf(count)}`,
  skip: (open: number, failed: number) => `Go on without ${open === 1 ? "the open page" : `the ${open} open pages`}${failed === 0 ? "" : ` and ${failed === 1 ? "the page" : `the ${failed} pages`} that Assist could not read`}`,
  cancel: "Do not use this file",
} as const;

type Props = { state: SpecPagesState; progress?: ModelProgress; onRead: () => void; onSkip: () => void; onGoOn: () => void; onCancel: () => void };

export function SpecPages({ state: { pages, reads, busy }, progress, onRead, onSkip, onGoOn, onCancel }: Props) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that the person used goes away at the start and at the end of a read.
  useEffect(() => heading.current?.focus(), [busy]);
  const { file, unread } = pages;
  const count = unread.length;
  const open = reads?.filter(({ status }) => status === "waiting" || status === "reading").length ?? count;
  const failed = reads?.filter(({ status }) => status === "not-read").length ?? 0;
  const shown = busy ? reads : reads?.filter(({ status }) => status === "not-read");
  const canGoOn = hasOtherText(pages);
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1} className="export-card__title">
        {SPEC_PAGES_TEXT.title}
      </h2>
      {busy ? (
        <WorkingLine text={SPEC_PAGES_TEXT.reading(count)} progress={progress} className="compare__note" />
      ) : reads !== undefined ? (
        <p className="error" role="alert">
          {SPEC_PAGES_TEXT.notRead(count)}
        </p>
      ) : (
        <p className="compare__note">{SPEC_PAGES_TEXT.lead(file.name, count)}</p>
      )}
      {!busy && <p className="compare__note">{canGoOn || reads === undefined ? SPEC_PAGES_TEXT.note : SPEC_PAGES_TEXT.noText}</p>}
      <ul className="build-limits" aria-label={SPEC_PAGES_TEXT.list}>
        {shown === undefined ? unread.map(({ page, detail }) => <li key={page}>{`Page ${page}: ${detail}`}</li>) : shown.map((read) => <li key={read.page}>{pageReadLine(read)}</li>)}
      </ul>
      <div className="submission-drop__buttons">
        {!busy && (
          <button type="button" className="small-button" onClick={onRead}>
            {reads === undefined ? SPEC_PAGES_TEXT.read(count) : SPEC_PAGES_TEXT.again(count)}
          </button>
        )}
        {!busy && canGoOn && (
          <button type="button" className="small-button" onClick={onGoOn}>
            {SPEC_PAGES_TEXT.goOn(count)}
          </button>
        )}
        {busy && open > 0 && (
          <button type="button" className="small-button" onClick={onSkip}>
            {SPEC_PAGES_TEXT.skip(open, failed)}
          </button>
        )}
        <button type="button" className="small-button" onClick={onCancel}>
          {SPEC_PAGES_TEXT.cancel}
        </button>
      </div>
    </section>
  );
}
