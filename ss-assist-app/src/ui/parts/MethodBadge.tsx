import type { Method } from "../../domain/proposal";

// Whole seconds show no decimals, as in the artboards: "6 s", "1.200 s".
export function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? `${seconds} s` : `${seconds.toFixed(3)} s`;
}

// How the action was produced. A model method shows the real model id, the task, and the duration.
// Either method shows a one-line detail when it has one, such as the check summary.
export function MethodBadge({ method, detail }: { method: Method; detail?: string }) {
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
      <span className="method-badge__task">{method.task}</span>
      <span className="method-badge__duration">{formatDuration(method.durationMs)}</span>
      {detail && <span className="method-badge__task">{detail}</span>}
    </div>
  );
}
