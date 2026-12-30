import { memo, useId, useState } from "react";
import type { Source } from "../../domain/proposal";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { useReadOnly } from "../read-only";
import { useRulesControl, useSourceReader, viewerOf, type ViewableSource } from "./source-reader";
import { canView, SourceViewer } from "./SourceViewer";

// "4 fields", "1 field". The size keys are plural nouns.
function formatCount(key: string, count: number): string {
  const word = count === 1 && key.endsWith("s") ? key.slice(0, -1) : key;
  return `${count} ${word}`;
}

export function formatSize(size: Record<string, number>): string {
  return Object.entries(size)
    .map(([key, count]) => formatCount(key, count))
    .join(", ");
}

// One formatter for every row. toLocaleTimeString makes a new formatter for each call, and that took most of the time of
// each redraw of a long source list.
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

// The time read, in the person's local time.
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return TIME.format(date);
}

export type SourceRowProps = {
  source: Source;
};

// The Show control of a source and its viewer, or nothing for a source with no viewer. The cards of the case use it too
// (slice 7 Task 19), and the configuration cards of the open scheme (Task 20). Hide unmounts the viewer, so the data that
// it read goes.
export function SourceShow({ source }: { source: ViewableSource }) {
  const [showing, setShowing] = useState(false);
  const viewerId = useId();
  const reader = useSourceReader();
  const { debug } = useDebug();
  if (!canView(source, reader, debug)) return null;
  return (
    <>
      <button
        type="button"
        className="small-button source-row__toggle"
        aria-expanded={showing}
        aria-controls={viewerId}
        aria-label={`${showing ? "Hide" : "Show"} ${source.name}`}
        onClick={() => setShowing((value) => !value)}
      >
        {showing ? "Hide" : "Show"}
      </button>
      <div id={viewerId} className="source-row__body">
        {showing && <SourceViewer source={source} />}
      </div>
    </>
  );
}

// One source that the Load stage read, in every loop. It shows the name, the environment, the time read, and the size.
// Debug adds the API path and the Field names control (Nic, decision D4 of 2026-11-26). Open, the control shows the
// field names.
// Task 9af: a source of a kind with a viewer has a Show control. Open, the card reads the source again, one page at a
// time. Hide unmounts the viewer, so the data that it read goes. Slice 7 Task 19: document templates have Show in debug
// only.
// It is a memo, because a tick in the export draws the page again and the sources do not change.
export const SourceRow = memo(function SourceRow({ source }: SourceRowProps) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const reader = useSourceReader();
  const { debug } = useDebug();
  // Slice 7 Task 19: a rules card of the open scheme, in the session's environment, also opens the rules view.
  const rulesControl = useRulesControl();
  const kind = viewerOf(source);
  const opensRules =
    rulesControl !== undefined && kind?.kind === "rules" && kind.schemeId === rulesControl.schemeId && reader !== null && source.environment === reader.environment;
  const readOnly = useReadOnly();
  const fields = source.fields ?? [];

  return (
    <li className="source-row">
      <div className="source-row__head">
        <span className="source-row__name">{source.name}</span>
        {readOnly && <span className="source-row__read-only">Read only</span>}
      </div>
      <div className="source-row__meta">
        <EnvTag environment={source.environment} />
        {debug && <code className="source-row__path">{source.path}</code>}
        <time dateTime={source.readAt}>read {formatTime(source.readAt)}</time>
        <span>{formatSize(source.size)}</span>
        {source.note && <span className="source-row__note">{source.note}</span>}
      </div>
      {opensRules && (
        <button type="button" className="small-button source-row__toggle" disabled={rulesControl?.disabled} onClick={() => rulesControl?.open()}>
          Rules
        </button>
      )}
      <SourceShow source={source} />
      {debug && (
        <>
          <button
            type="button"
            className="small-button source-row__toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((value) => !value)}
          >
            Field names
          </button>
          <div id={bodyId} className="source-row__body" hidden={!open}>
            {fields.length === 0 ? (
              <p className="source-row__empty">No field names were recorded.</p>
            ) : (
              <ul className="source-row__fields">
                {fields.map((field, index) => (
                  <li key={`${index}:${field}`}>
                    <code>{field}</code>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </li>
  );
});

// A part of the record that the Load stage did not read. It is always listed with the sources.
export function NotReadRow({ text }: { text: string }) {
  return (
    <li className="source-row source-row--not-read">
      <span className="source-row__not-read">Not read</span>
      <span>{text}</span>
    </li>
  );
}
