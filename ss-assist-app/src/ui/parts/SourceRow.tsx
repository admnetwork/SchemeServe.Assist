import { memo, useId, useState, type MouseEvent, type ReactNode } from "react";
import type { Source } from "../../domain/proposal";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { CaseMarkIcon, CaseSourceIcon, Chevron, LockIcon, type CaseSourceIconName } from "../icons";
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

// The icon of a source, by the kind of its viewer. A source with no viewer has the icon of a page.
const SOURCE_ICONS: Partial<Record<NonNullable<ReturnType<typeof viewerOf>>["kind"], CaseSourceIconName>> = {
  "question-set": "set",
  rules: "set",
  lookup: "answers",
  lookups: "answers",
  insurers: "client",
  "insurers-by-id": "client",
};

// The id in the path of a read: the last part that is a number, or the scheme of the query. Undefined for a list.
export function sourceId({ path }: Pick<Source, "path">): string | undefined {
  const [route = "", query = ""] = path.split("?");
  return route.split("/").filter((part) => /^\d+$/.test(part)).at(-1) ?? /(?:^|&)schemes?=(\d+)(?:&|$)/i.exec(query)?.[1];
}

type SourceHeadProps = {
  source: ViewableSource;
  // Absent for a source with no viewer. The row is then not a control, and it has no chevron.
  press?: { open: boolean; viewerId: string; toggle: () => void };
  children: ReactNode;
};

// The head of a source: its icon, its name, and its facts. A press on any place of it opens the viewer. The control is
// around the name only, and its press area covers the head, so a screen reader reads the facts as text. The facts are above
// that area, so a mouse can select them. A press on a fact opens the viewer too, but not when it selected text.
export function SourceHead({ source, press, children }: SourceHeadProps) {
  const readOnly = useReadOnly();
  const kind = viewerOf(source);
  const pressFacts = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element) || event.target.closest("button, a")) return;
    if (window.getSelection()?.isCollapsed === false) return;
    press?.toggle();
  };
  const title = (
    <>
      <span className="source-row__icon">
        <CaseSourceIcon name={(kind && SOURCE_ICONS[kind.kind]) ?? "record"} />
      </span>
      <span className="source-row__name">{source.name}</span>
    </>
  );
  return (
    <div className={press ? "source-row__line source-row__line--press" : "source-row__line"} onClick={press && pressFacts}>
      <div className="source-row__head">
        {press ? (
          <button type="button" className="source-row__press" aria-expanded={press.open} aria-controls={press.open ? press.viewerId : undefined} aria-label={`${press.open ? "Hide" : "Show"} ${source.name}`} onClick={press.toggle}>
            <Chevron open={press.open} size={14} />
            {title}
          </button>
        ) : (
          title
        )}
        {readOnly && (
          <span className="source-row__read-only">
            <LockIcon />
            Read only
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

// The open state of a source and its viewer. Hide unmounts the viewer, so the data that it read goes.
export function useSourcePress(source: ViewableSource) {
  const [open, setOpen] = useState(false);
  const viewerId = useId();
  const reader = useSourceReader();
  const { debug } = useDebug();
  const press = canView(source, reader, debug) ? { open, viewerId, toggle: () => setOpen((value) => !value) } : undefined;
  const viewer = press && open && (
    <div id={viewerId} className="source-row__body">
      <SourceViewer source={source} />
    </div>
  );
  return { press, viewer };
}

export type SourceRowProps = {
  source: Source;
  // Content that is always open in the card, such as the text of the submission.
  children?: ReactNode;
};

// The Show control of a source and its viewer, or nothing for a source with no viewer. The cards of the case use it
// (slice 7 Task 19). Hide unmounts the viewer, so the data that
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
// Task 9af: a source of a kind with a viewer opens with a press on its row. Open, the card reads the source again, one page at a
// time. Hide unmounts the viewer, so the data that it read goes. Slice 7 Task 19: document templates have Show in debug
// only.
// It is a memo, because a tick in the export draws the page again and the sources do not change.
export const SourceRow = memo(function SourceRow({ source, children }: SourceRowProps) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const reader = useSourceReader();
  const { debug } = useDebug();
  // Slice 7 Task 19: a rules card of the open scheme, in the session's environment, also opens the rules view.
  const rulesControl = useRulesControl();
  const kind = viewerOf(source);
  const opensRules =
    rulesControl !== undefined && kind?.kind === "rules" && kind.schemeId === rulesControl.schemeId && reader !== null && source.environment === reader.environment;
  const { press, viewer } = useSourcePress(source);
  const id = sourceId(source);
  const fields = source.fields ?? [];

  return (
    <li className="source-row">
      <SourceHead source={source} press={press}>
        <div className="source-row__meta">
          <EnvTag environment={source.environment} />
          {id !== undefined && <code className="source-row__id">{id}</code>}
          <time dateTime={source.readAt}>read {formatTime(source.readAt)}</time>
          {debug && <code className="source-row__path">{source.path}</code>}
        </div>
        <div className="source-row__meta source-row__count">
          <span>{formatSize(source.size)}</span>
          {source.note && <span className="source-row__note">{source.note}</span>}
        </div>
      </SourceHead>
      {opensRules && (
        <button type="button" className="small-button source-row__toggle" disabled={rulesControl?.disabled} onClick={() => rulesControl?.open()}>
          Rules
        </button>
      )}
      {viewer}
      {children !== undefined && <div className="source-row__body source-row__body--open">{children}</div>}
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

// The parts that the Load stage did not read, in one card, as in artboards C03 and E10. The card is always in the list with
// the sources.
export function NotReadCard({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <li className="source-row source-row--not-read">
      <span className="not-read__icon">
        <CaseMarkIcon name="not-read" size={16} />
      </span>
      <div className="not-read__text">
        <span className="not-read__title">Not read</span>
        <ul className="not-read__list">
          {lines.map((text, index) => (
            <li key={`${index}:${text}`}>{text}</li>
          ))}
        </ul>
      </div>
    </li>
  );
}
