import { useId, useState, type ReactNode } from "react";
import type { Source } from "../../domain/proposal";
import { EnvTag } from "../EnvTag";

// "4 fields", "1 field". The size keys are plural nouns.
function formatCount(key: string, count: number): string {
  const word = count === 1 && key.endsWith("s") ? key.slice(0, -1) : key;
  return `${count} ${word}`;
}

function formatSize(size: Record<string, number>): string {
  return Object.entries(size)
    .map(([key, count]) => formatCount(key, count))
    .join(", ");
}

// The time read, in the person's local time.
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export type SourceRowProps = {
  source: Source;
  // The open body, for example the question-set tree. With no body, the row shows the field names.
  body?: ReactNode;
  // The toggle label for the body.
  bodyLabel?: string;
};

// One source that the Load stage read. Closed, it shows the summary. Open, it shows the body or the field names.
export function SourceRow({ source, body, bodyLabel = "Details" }: SourceRowProps) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const readOnly = source.environment === "live";
  const fields = source.fields ?? [];

  return (
    <li className="source-row">
      <div className="source-row__head">
        <span className="source-row__name">{source.name}</span>
        {readOnly && <span className="source-row__read-only">Read only</span>}
      </div>
      <div className="source-row__meta">
        <EnvTag environment={source.environment} />
        <code className="source-row__path">{source.path}</code>
        <time dateTime={source.readAt}>read {formatTime(source.readAt)}</time>
        <span>{formatSize(source.size)}</span>
      </div>
      <button
        type="button"
        className="small-button source-row__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        {body === undefined ? "Field names" : bodyLabel}
      </button>
      <div id={bodyId} className="source-row__body" hidden={!open}>
        {body !== undefined ? (
          body
        ) : fields.length === 0 ? (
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
    </li>
  );
}

// A part of the record that the Load stage did not read. It is always listed with the sources.
export function NotReadRow({ text }: { text: string }) {
  return (
    <li className="source-row source-row--not-read">
      <span className="source-row__not-read">Not read</span>
      <span>{text}</span>
    </li>
  );
}
