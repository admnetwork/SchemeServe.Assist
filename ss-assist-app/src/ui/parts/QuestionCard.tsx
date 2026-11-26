import type { ReactNode } from "react";

// The question card of the design (design/README.md, Components): Assist asks the person, and the person answers
// with the controls under the question. This is the open state. The caller shows the answered state.
// The rule test uses it first, artboard R05.
export function QuestionCard({ label, question, note, children }: { label: string; question: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="question-card">
      <svg className="question-card__icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1" />
      </svg>
      <div className="question-card__body">
        <div className="question-card__label">{label}</div>
        <div className="question-card__question">{question}</div>
        {note !== undefined && <div className="question-card__note">{note}</div>}
        <div className="question-card__answers">{children}</div>
      </div>
    </div>
  );
}
