import type { EnvironmentName } from "../client/environments";
import { useReadOnly } from "./read-only";

// The environment tag. In a read-only session it says that the environment is read only (slice 13 Task 2).
export function EnvTag({ environment }: { environment: EnvironmentName }) {
  if (useReadOnly()) {
    return (
      <span className={`env-tag env-tag--${environment} mono`}>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 018 0v3" />
        </svg>
        {`${environment.toUpperCase()}, read only`}
      </span>
    );
  }
  return <span className={`env-tag env-tag--${environment} mono`}>{environment.toUpperCase()}</span>;
}

// The short tag that the sign-in panel shows on each environment choice.
export function EnvChoiceTag({ environment }: { environment: EnvironmentName }) {
  return <span className={`env-tag env-tag--${environment} mono`}>{environment.toUpperCase()}</span>;
}
