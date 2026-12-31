import { READING_LABEL } from "../../jobs/rules/test-text";

// The label on every result of the rule test, artboard R06.
export function ReadingLabel() {
  return (
    <p className="reading-label">
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1" />
      </svg>
      <span>{READING_LABEL}</span>
    </p>
  );
}
