import { useRef, useState } from "react";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { FindScheme, type SchemeChoice } from "./FindScheme";

export type SubjectBarProps = {
  session: Session;
  fetch: FetchLike;
  // Task 3 opens the chosen scheme. Until then a choice only closes the panel.
  onOpen?: (choice: SchemeChoice) => void;
  onSessionEnded?: () => void;
};

export function SubjectBar({ session, fetch, onOpen, onSessionEnded }: SubjectBarProps) {
  const [finding, setFinding] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // The focus goes back to "Open or find", so a keyboard user does not lose the place.
  function close() {
    setFinding(false);
    button.current?.focus();
  }

  return (
    <>
      <div className="subject-bar">
        <span className="subject-bar__label">Subject</span>
        <span className="subject-bar__empty">No subject yet</span>
        <button
          ref={button}
          type="button"
          className="small-button"
          aria-expanded={finding}
          aria-controls={finding ? "find-scheme" : undefined}
          onClick={() => setFinding((open) => !open)}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          Open or find
        </button>
      </div>
      {finding && (
        <div className="find-scheme-layer" id="find-scheme">
          <FindScheme
            session={session}
            fetch={fetch}
            onClose={close}
            onSessionEnded={onSessionEnded}
            onOpen={(choice) => {
              close();
              onOpen?.(choice);
            }}
          />
        </div>
      )}
    </>
  );
}
