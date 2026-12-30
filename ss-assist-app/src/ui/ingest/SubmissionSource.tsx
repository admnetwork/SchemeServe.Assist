import { useEffect, useRef, type ReactNode } from "react";
import type { QuoteSpan } from "../../domain/ingest/review";

// The submission in part 1 Context, open, as the canvas note factsreview says. The quote of the selected fact or
// decision is marked. Each mark is a span that code found in the submission, never model text. The text stays in
// React state. It shows as plain text only.

export const SUBMISSION_SOURCE_TEXT = {
  label: "Submission text",
  note: "The quote of the selected fact is marked.",
} as const;

export type SubmissionSourceProps = {
  text: string;
  marks: readonly QuoteSpan[];
};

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

export function SubmissionSource({ text, marks }: SubmissionSourceProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // jsdom has no scrollIntoView.
    box.current?.querySelector("mark")?.scrollIntoView?.({ block: "nearest" });
  }, [marks]);
  return (
    <section className="submission-source" aria-label={SUBMISSION_SOURCE_TEXT.label} data-clarity-mask="true">
      <p className="submission-source__note">{SUBMISSION_SOURCE_TEXT.note}</p>
      <div ref={box} className="submission-source__text">
        {markedText(text, marks)}
      </div>
    </section>
  );
}
