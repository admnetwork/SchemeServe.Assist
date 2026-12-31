import { createContext, useContext } from "react";

// Shows Context when it is folded to its rail. Escape gives the focus back to the opener. The workspace gives the function. Without one, Context is on the page.
export const ShowContext = createContext<(opener: HTMLElement) => void>(() => {});

export const SHOW_IN_SUBMISSION = "Show in the submission";

// The control of a fact that marks its quote in the submission in Context.
export function ShowInSubmission({ onSelect }: { onSelect: () => void }) {
  const showContext = useContext(ShowContext);
  return (
    <button
      type="button"
      className="check-status__link"
      onClick={(event) => {
        onSelect();
        showContext(event.currentTarget);
      }}
    >
      {SHOW_IN_SUBMISSION}
    </button>
  );
}
