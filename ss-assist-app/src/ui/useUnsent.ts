import { useLayoutEffect } from "react";

// Input that only a panel holds, and that the person did not submit: a text, a file, or a choice. It is lost when the panel
// closes, so no tool of the chat closes the panel while it is there (slice 13 Task 15). report must stay the same function.
export type ReportUnsent = (has: boolean) => void;

export function useUnsent(has: boolean, report?: ReportUnsent) {
  useLayoutEffect(() => {
    report?.(has);
    return () => report?.(false);
  }, [has, report]);
}
