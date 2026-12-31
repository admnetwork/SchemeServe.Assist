import { useLayoutEffect } from "react";

// Input that only a panel holds, and that the person did not submit: a text, a file, or a choice. It is lost when the panel
// closes, so no tool of the chat closes the panel while it is there (slice 13 Task 15). report must stay the same function.
// count is the number of choices that the question before a leave names (slice 19 Task 24). 0 means that a
// leave needs no question: the person has the input in a file, or can give it again in a few seconds.
export type ReportUnsent = (has: boolean, count?: number) => void;

export function useUnsent(has: boolean, report?: ReportUnsent, count?: number) {
  useLayoutEffect(() => {
    if (has && count !== undefined) report?.(has, count);
    else report?.(has);
    return () => report?.(false);
  }, [has, report, count]);
}
