import { useId } from "react";
import type { QuestionSetVersion } from "../client/schemes";
import { JobIcon } from "./icons";
import { VERSIONS, type SchemeChoice } from "../jobs/find/scheme-choice";

type SchemeChipProps = {
  subject: SchemeChoice;
  // True when the last open of this scheme failed. A click on a version then tries again.
  failed?: boolean;
  // The reason that the versions are off, or undefined.
  versionsOff?: string;
  // A choice of the other version reads that version again.
  onVersion(version: QuestionSetVersion): void;
};

// The subject chip for a scheme: name, id in mono, and the version of the question set.
export function SchemeChip({ subject, failed = false, versionsOff, onVersion }: SchemeChipProps) {
  const failedId = useId();
  return (
    <div role="group" aria-label="Open scheme" className="subject-chip">
      <span className="subject-chip__kind">
        <JobIcon name="layers" />
        Scheme
      </span>
      <span className={subject.name ? "subject-chip__name" : "subject-chip__name subject-bar__empty"}>{subject.name || "No name"}</span>
      <span className="mono subject-chip__id">{subject.schemeId}</span>
      {failed && (
        <span id={failedId} className="subject-chip__failed">
          Not opened. Select a version to read it again.
        </span>
      )}
      <span role="group" aria-label="Question set version" className="subject-chip__versions">
        {VERSIONS.map((choice) => (
          <button
            key={choice.value}
            type="button"
            className="subject-chip__version"
            disabled={versionsOff !== undefined}
            title={versionsOff}
            aria-pressed={subject.version === choice.value}
            aria-describedby={failed ? failedId : undefined}
            onClick={() => onVersion(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </span>
    </div>
  );
}
