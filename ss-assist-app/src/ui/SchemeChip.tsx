import type { QuestionSetVersion } from "../client/schemes";
import { VERSIONS, type SchemeChoice } from "./FindScheme";

type SchemeChipProps = {
  subject: SchemeChoice;
  // A choice of the other version reads that version again.
  onVersion(version: QuestionSetVersion): void;
};

// The subject chip for a scheme: name, id in mono, and the version of the question set.
export function SchemeChip({ subject, onVersion }: SchemeChipProps) {
  return (
    <div role="group" aria-label="Open scheme" className="subject-chip">
      <span className={subject.name ? "subject-chip__name" : "subject-chip__name subject-bar__empty"}>{subject.name || "No name"}</span>
      <span className="mono subject-chip__id">{subject.schemeId}</span>
      <span role="group" aria-label="Question set version" className="subject-chip__versions">
        {VERSIONS.map((choice) => (
          <button
            key={choice.value}
            type="button"
            className="subject-chip__version"
            aria-pressed={subject.version === choice.value}
            onClick={() => onVersion(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </span>
    </div>
  );
}
