import { useEffect, useRef, useState } from "react";
import type { CardFold } from "./Card";

// The fold of one step of the import page (slice 19 Task 8, I2). A step folds one time when it is finished, and the person
// can open it again. `isHeld` is an open choice or a problem that only this step shows: the step then stays open, with no
// control to fold it. `problem` is an open item that the folded line names in red.
export type StepFoldInput = { isDone: boolean; isHeld?: boolean; canFold?: boolean; line: string; problem?: string | undefined };

export function useStepFold({ isDone, isHeld = false, canFold = isDone, line, problem }: StepFoldInput): CardFold | undefined {
  const [open, setOpen] = useState(!isDone || isHeld);
  const held = useRef(isHeld);
  held.current = isHeld;
  useEffect(() => setOpen(!isDone || held.current), [isDone]);
  if (isHeld || !canFold) return undefined;
  return { open, line, problem, toggle: () => setOpen((value) => !value) };
}
