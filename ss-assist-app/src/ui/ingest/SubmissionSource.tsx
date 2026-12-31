import { useEffect, useRef, type ReactNode } from "react";
import type { QuoteSpan } from "../../domain/ingest/review";
import type { Submission } from "../../domain/ingest/submission";
import { markdownDocument } from "../../domain/office/file-document";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";

// The submission in part 1 Context, open in its own source card (N11 of slice 19). It shows from the drop on, so the person
// can read it while the model works. The canvas note factsreview gives the marks. The quote of the selected fact or
// decision is marked. Each mark is a span that code found in the submission, never model text. The text stays in
// React state. It shows as plain text only.

export const SUBMISSION_SOURCE_TEXT = {
  label: "Submission text",
  note: "The quote of the selected fact is marked.",
} as const;

export type SubmissionSourceProps = {
  text: string;
  // Absent before the review. No fact is there to select.
  marks?: readonly QuoteSpan[];
  // The document of the person, for its View button.
  file?: Pick<Submission, "name" | "kind">;
};

const NO_MARKS: readonly QuoteSpan[] = [];

// The text in pieces, with each mark in its own piece. Overlapping marks join.
export function markedText(text: string, marks: readonly Pick<QuoteSpan, "start" | "end">[]): ReactNode[] {
  const sorted = [...marks].sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let at = 0;
  for (const mark of sorted) {
    const start = Math.max(mark.start, at);
    if (mark.end <= start) continue;
    if (start > at) out.push(text.slice(at, start));
    out.push(<mark key={`${start}:${mark.end}`}>{text.slice(start, mark.end)}</mark>);
    at = mark.end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export function SubmissionSource({ text, marks, file }: SubmissionSourceProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // jsdom has no scrollIntoView.
    box.current?.querySelector("mark")?.scrollIntoView?.({ block: "nearest" });
  }, [marks]);
  return (
    <section className="submission-source" aria-label={SUBMISSION_SOURCE_TEXT.label} data-clarity-mask="true">
      {marks !== undefined && <p className="submission-source__note">{SUBMISSION_SOURCE_TEXT.note}</p>}
      {/* Only a Markdown file has a formatted view (slice 19 Task 25). "Sanitise data" has its own View. */}
      {file?.kind === "markdown" && <ViewButton label={`${FILE_VIEWER_TEXT.view} ${file.name}`} file={() => markdownDocument(file.name, text, "submission")} />}
      <div ref={box} className="submission-source__text">
        {markedText(text, marks ?? NO_MARKS)}
      </div>
    </section>
  );
}
