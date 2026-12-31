import { useCallback, useRef, useState } from "react";
import type { LeaveQuestion } from "./leave";

// The open question before a click that drops work (slice 19 Task 24). It holds one question. The words come from leave.ts,
// and the UI shows them. An action with no question runs at once.
type Asked = { question: LeaveQuestion; go: () => void; onStay?: () => void };

export function useLeave() {
  const [asked, setAsked] = useState<Asked>();
  // Each answer counts one time, also when two events come before the next render.
  const now = useRef<Asked>();
  const change = useCallback((next: Asked | undefined) => {
    const before = now.current;
    now.current = next;
    setAsked(next);
    return before;
  }, []);
  const stay = useCallback(() => change(undefined)?.onStay?.(), [change]);
  // Closes the question with no answer.
  const close = useCallback(() => void change(undefined), [change]);
  const leave = useCallback(() => change(undefined)?.go(), [change]);
  const ask = useCallback(
    (question: LeaveQuestion | undefined, go: () => void, onStay?: () => void) => {
      if (question === undefined) return go();
      change({ question, go, onStay })?.onStay?.();
    },
    [change],
  );
  return { question: asked?.question, ask, stay, leave, close };
}

export type Leaving = ReturnType<typeof useLeave>;
