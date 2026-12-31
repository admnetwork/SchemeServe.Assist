import { useId, type ReactNode } from "react";
import type { Source } from "../../domain/proposal";
import { useDebug } from "../debug";
import { EnvTag } from "../EnvTag";
import { CaseSourceIcon, Chevron, type CaseSourceIconName } from "../icons";
import { formatTime } from "../parts/SourceRow";
import { useReadOnly } from "../read-only";

// One source of the open case in Context, artboard C03. A press on the head opens and closes it. CaseContext holds the open state.
// The head shows the title, the environment, the code, the time read, and the summary. Debug adds the API path.
// A source with no body has a head that does not open.
// The title, the code, and the summary come from the caller. The Source record holds no case value and no client name.

export type CaseSourceRowProps = {
  title: string;
  icon: CaseSourceIconName;
  source: Source;
  // The ids of the source, such as "620001 / 790001". Absent when the source has no id to show.
  code?: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
};

export function CaseSourceRow({ title, icon, source, code, summary, open, onToggle, children }: CaseSourceRowProps) {
  const bodyId = useId();
  const { debug } = useDebug();
  const readOnly = useReadOnly();
  const opens = children !== undefined && children !== null && children !== false;
  const head = (
    <>
      {opens && <Chevron open={open} size={14} />}
      <CaseSourceIcon name={icon} />
      <span className="scheme-source__summary">
        <span className="source-row__head">
          <span className="source-row__name">{title}</span>
          {readOnly && (
            <span className="source-row__read-only case-source__read-only">
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V8a4 4 0 018 0v3" />
              </svg>
              Read only
            </span>
          )}
        </span>
        <span className="source-row__meta">
          <EnvTag environment={source.environment} />
          {code !== undefined && <code className="scheme-source__id">{code}</code>}
          {debug && <code className="source-row__path">{source.path}</code>}
          <time dateTime={source.readAt}>read {formatTime(source.readAt)}</time>
        </span>
        <span className="scheme-source__counts">{summary}</span>
      </span>
    </>
  );

  return (
    <li className="source-row source-row--scheme case-source" aria-label={title}>
      {opens ? (
        <button
          type="button"
          className="scheme-source__head"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
        >
          {head}
        </button>
      ) : (
        <div className="scheme-source__head case-source__head--fixed">{head}</div>
      )}
      {opens && (
        <div id={bodyId} className="scheme-source__body" hidden={!open}>
          {children}
        </div>
      )}
    </li>
  );
}
