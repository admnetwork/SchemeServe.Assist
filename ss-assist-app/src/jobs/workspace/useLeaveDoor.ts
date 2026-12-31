import { useEffect, useRef, type MutableRefObject } from "react";
import type { InProgress } from "../leave";
import { useLeave } from "../useLeave";
import type { AskLeaveTo, Leave } from "./leave-to";

// The one question before a click drops work (slice 19 Task 24), and the refs to the actions of the last render. A hook that
// comes early in the render uses the refs, because leaveActions fills them at the end of the render.

export function useLeaveDoor() {
  const leaving = useLeave();
  // What the person did not finish, at the moment of the call.
  const work = useRef<() => InProgress>(() => ({}));
  // The question holds the name of the control, not a function. So the answer uses the state of the page at the answer, not
  // at the question.
  const go = useRef<(leave: Leave) => void>(() => {});
  const ask = useRef<AskLeaveTo>(() => {});
  return { leaving, work, go, ask };
}

export type LeaveDoor = ReturnType<typeof useLeaveDoor>;

// Gives the page a function that asks before go drops work in progress, such as a sign-out.
export type AskLeaveRef = MutableRefObject<((go: () => void) => void) | null>;

export function useSignOutAsks(askLeave: AskLeaveRef | undefined, { ask }: LeaveDoor): void {
  useEffect(() => {
    if (askLeave === undefined) return;
    askLeave.current = (go) => ask.current({ to: "sign-out", go });
    return () => void (askLeave.current = null);
  });
}

// A question about a note that Assist saves is about its result, and the result is here now.
export function useNoteSaveEnds(noteSaves: boolean, { leaving: { stay } }: LeaveDoor): void {
  useEffect(() => {
    if (!noteSaves) stay();
  }, [noteSaves, stay]);
}
