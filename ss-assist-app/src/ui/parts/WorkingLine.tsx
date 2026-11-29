import { useEffect, useState } from "react";

// The line that shows that Assist is working on a model job: a glyph that moves, the status text with a shimmer, and
// the time since the line first showed. The time keeps counting when the text changes, so it is the time of the whole
// job. With reduced motion, the glyph and the text stay still, and only the time changes.

export const WORKING_FRAMES = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"] as const;

const FRAME_MS = 120;
const STILL_FRAME = "✻";

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// "42 s", or "1 min 5 s" from one minute.
export function elapsedText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function WorkingLine({ text }: { text: string }) {
  const [still] = useState(reducedMotion);
  const [start] = useState(() => Date.now());
  const [frame, setFrame] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (still) return;
    const id = window.setInterval(() => setFrame((n) => (n + 1) % WORKING_FRAMES.length), FRAME_MS);
    return () => window.clearInterval(id);
  }, [still]);

  useEffect(() => {
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [start]);

  return (
    <p className={still ? "working-line working-line--still" : "working-line"}>
      <span className="working-line__glyph" aria-hidden="true">
        {still ? STILL_FRAME : WORKING_FRAMES[frame]}
      </span>
      <span className="working-line__text" role="status" aria-live="polite">
        {text}
      </span>
      <span className="working-line__time" aria-hidden="true">
        {elapsedText(seconds)}
      </span>
    </p>
  );
}
