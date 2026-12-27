import { useEffect, useRef } from "react";
import { NOTE_TEXT } from "./note-text";

// "Why this change?" after a save that passed its read-back (slice 13 Task 29).

// seen has the proposals whose result came into view already. So the page scrolls once for each run, and not when the person comes
// back to the proposal. The focus stays where it is, because the person can type a message at that moment.
export function WhyChange({ proposalId, seen, onOpen }: { proposalId: string; seen: Set<string>; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seen.has(proposalId)) return;
    seen.add(proposalId);
    // jsdom has no scrollIntoView.
    box.current?.scrollIntoView?.({ block: "center" });
  }, [proposalId, seen]);
  return (
    <div ref={box} className="note-item">
      <button type="button" className="small-button" onClick={onOpen}>
        {NOTE_TEXT.whyChange}
      </button>
      <p className="note-text__meta">{NOTE_TEXT.whyChangeLead}</p>
    </div>
  );
}
