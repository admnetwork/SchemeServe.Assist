import type { ReactNode } from "react";
import { StageIcon, type StageState } from "../icons";

// The progress of a job with many units (N2 and BU6 of slice 19, artboards S02 and A03): the bar with its percentage, and one row with
// a state for each unit. The submission and the build of a specification use it.

export type UnitTone = "waiting" | "running" | "done" | "part" | "failed" | "out";
export type UnitRow = { key: string; name: string; tone: UnitTone; stateText: string };

const ICONS: Record<UnitTone, StageState> = { waiting: "waiting", running: "busy", done: "done", part: "differs", failed: "stopped", out: "none" };

// line is the text above the bar. A null percent shows no bar.
export function ProgressBar({ label, percent, line }: { label: string; percent: number | null; line?: ReactNode }) {
  return (
    <>
      <div className="export-progress__line">
        {line}
        {percent !== null && <span>{`${percent}%`}</span>}
      </div>
      {percent !== null && (
        <div className="export-progress__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="export-progress__fill" style={{ width: `${percent}%` }} />
        </div>
      )}
    </>
  );
}

export function UnitRows({ label, rows, className }: { label: string; rows: readonly UnitRow[]; className?: string }) {
  return (
    <ul className={className === undefined ? "mapping-run__units" : `mapping-run__units ${className}`} aria-label={label}>
      {rows.map(({ key, name, tone, stateText }) => (
        <li key={key} className={`mapping-run__unit mapping-run__unit--${tone}`}>
          <StageIcon state={ICONS[tone]} />
          <span className="mapping-run__unit-pages">{name}</span>
          <span className="mapping-run__unit-state">{stateText}</span>
        </li>
      ))}
    </ul>
  );
}
