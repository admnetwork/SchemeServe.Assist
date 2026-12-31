import { useId } from "react";
import type { ToCompare } from "../../jobs/build/spec-compared";
import { plural } from "../text";

// The tick box with which the person says that they compared a page with the specification (slice 19 Task 16). It writes nothing.

export const COMPARED_TEXT = {
  page: "I have compared this page with the specification",
  rest: "I have compared the points that belong to no page",
  restNote: "Each page has its own tick for the other points.",
  note: (count: number, isDone: boolean) => `${isDone ? "You closed" : "This closes"} ${plural(count, "point", "points")}. It does not change the build. If the build changes here, Assist removes the tick.`,
  changed: "The build changed here after you compared it. Compare it again.",
  status: (count: number) => `You compared ${plural(count, "point", "points")} with the specification.`,
} as const;

type Props = { item: ToCompare; label: string; note?: string; of?: string; off: boolean; onCompared: (key: string, sign: string | undefined) => void };

export function ComparedTick({ item: { key, count, sign, compared }, label, note, of, off, onCompared }: Props) {
  const id = useId();
  if (count === 0) return null;
  return (
    <div className="compared-tick">
      <label className="compared-tick__label">
        <input type="checkbox" checked={compared === "yes"} disabled={off} aria-label={of === undefined ? label : `${label}: ${of}`} aria-describedby={id} onChange={({ target }) => onCompared(key, target.checked ? sign : undefined)} />
        {label}
      </label>
      <p id={id} className="compare__note">
        {compared === "changed" ? `${COMPARED_TEXT.changed} ` : ""}
        {COMPARED_TEXT.note(count, compared === "yes")}
        {note === undefined ? "" : ` ${note}`}
      </p>
    </div>
  );
}
