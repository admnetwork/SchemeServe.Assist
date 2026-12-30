import { useEffect, useState, useSyncExternalStore } from "react";
import { atWorkText, isSilent, phaseText, waitText, type ModelProgress, type StopKind } from "../../jobs/usage/model-progress";

// The line that shows that Assist waits on work in progress, such as a request, a model call, a read, or a check. It
// has a glyph that moves, the status text with a shimmer, and the time since the line first showed (or since
// startedAt). The time keeps counting when the text changes, so it is the time of the whole job. With reduced motion,
// the glyph and the text stay still, and only the time changes.
// With the progress of the model calls, it also says after the text what the model does (slice 11 Task 38).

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

export type WorkingLineProps = {
  // A function gets the words for the calls at work, such as ", 2 at work", or an empty text. It is for work with calls at the same time.
  text: string | ((atWork: string) => string);
  // The act calls of this work, from its Jobs.
  progress?: ModelProgress;
  // True keeps a line of its own for the phase below the text, also before the first phase. A phase that comes, or that is
  // longer, then does not move what is below. It is for a place that stays in view for minutes.
  phaseBelow?: boolean;
  // What the Stop button of this place does with the complete parts. Absent when the place has no Stop button.
  stop?: StopKind;
  // "small" is for a tight place, such as a row, a picker, or a button area: smaller text, the same glyph and time.
  size?: "normal" | "small";
  // The start of the work in epoch milliseconds. A parent gives it when the work can outlive this element, so that a
  // new element keeps the time. With no startedAt, the time counts from the mount.
  startedAt?: number;
  // False when a parent is already a live region, or when the place had no live region. The text then has no role.
  live?: boolean;
  // "span" puts the line inside phrasing content, such as a heading or a line of text.
  as?: "p" | "span";
  // The class of the place, for its spacing.
  className?: string;
};

const noProgress = () => undefined;
const noListener = () => noProgress;

export function WorkingLine({ text, progress, phaseBelow = false, stop, size = "normal", startedAt, live = true, as: Root = "p", className }: WorkingLineProps) {
  const model = useSyncExternalStore(progress?.subscribe ?? noListener, progress?.get ?? noProgress);
  const [still] = useState(reducedMotion);
  const [mountedAt] = useState(() => Date.now());
  const start = startedAt ?? mountedAt;
  const [frame, setFrame] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (still) return;
    const id = window.setInterval(() => setFrame((n) => (n + 1) % WORKING_FRAMES.length), FRAME_MS);
    return () => window.clearInterval(id);
  }, [still]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const step = typeof text === "string" ? text : text(atWorkText(model?.atWork ?? 0));
  const phase = model && isSilent(model) ? `${phaseText(model)} ${waitText(stop)}` : model && phaseText(model);
  const lead = phase === undefined ? step : `${/[.!?]$/.test(step) ? step : `${step}.`} `;
  const classes = ["working-line", size === "small" && "working-line--small", still && "working-line--still", phaseBelow && "working-line--phase-below", className].filter(Boolean).join(" ");
  return (
    <Root className={classes}>
      <span className="working-line__glyph" aria-hidden="true">
        {still ? STILL_FRAME : WORKING_FRAMES[frame]}
      </span>
      <span className="working-line__text" {...(live ? { role: "status", "aria-live": "polite" as const } : {})}>
        {phaseBelow ? (
          <>
            {lead}
            <span className="working-line__phase">{phase}</span>
          </>
        ) : (
          lead + (phase ?? "")
        )}
      </span>
      <span className="working-line__time" aria-hidden="true">
        {elapsedText(seconds)}
      </span>
    </Root>
  );
}
