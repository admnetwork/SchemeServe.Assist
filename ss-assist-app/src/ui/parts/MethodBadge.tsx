import type { Method } from "../../domain/proposal";
import { useDebug } from "../debug";

// What each model task did, in plain words. Debug shows the task key.
const TASK_PHRASE: Readonly<Record<string, string>> = {
  "scheme-edit": "drafted the change",
  "case-request": "read the request",
  "extract-facts": "read the facts",
  "map-submission": "mapped the facts",
  "choose-option": "chose an option",
  "match-options": "looked for the options",
  "write-submission": "wrote the section",
  "find-personal": "listed the personal data",
  "scheme-summary": "wrote the summary",
  echo: "replied",
};

// Whole seconds show no decimals, as in the artboards: "6 s", "1.200 s".
export function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? `${seconds} s` : `${seconds.toFixed(3)} s`;
}

// How the action was produced. A model method shows the real model id, the task, and the duration.
// Either method shows a one-line detail when it has one, such as the check summary. phrase replaces the words of the
// task, such as "mapped unit 2" for one unit of a mapping.
export function MethodBadge({ method, detail, phrase }: { method: Method; detail?: string; phrase?: string }) {
  const { debug } = useDebug();
  if (method.kind === "code") {
    return (
      <div className="method-badge">
        <span className="method-badge__kind">Code</span>
        {detail && <span className="method-badge__task">{detail}</span>}
      </div>
    );
  }
  return (
    <div className="method-badge">
      <span className="method-badge__kind">Model</span>
      <code className="method-badge__model">{method.model}</code>
      {debug ? (
        <>
          <span className="method-badge__task">{method.task}</span>
          <span className="method-badge__duration">{formatDuration(method.durationMs)}</span>
        </>
      ) : (
        <span className="method-badge__task">
          {phrase ?? TASK_PHRASE[method.task] ?? "did the task"} in {formatDuration(method.durationMs)}
        </span>
      )}
      {detail && <span className="method-badge__task">{detail}</span>}
    </div>
  );
}
