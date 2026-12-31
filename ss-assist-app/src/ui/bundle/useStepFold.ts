import { useCallback, useEffect, useRef, useState } from "react";
import type { CardFold } from "./Card";

// The fold of one step of the import page (slice 19 Task 8, I2). Only a press folds a step: the person's own press of its
// control, or `close` in the press that goes to the next step. A choice, a typed letter, and a new plan never fold it.
// - canFold: false while the step is not finished. The step is then open, with no control to fold it.
// - isHeld: an open choice or a problem that only this step shows. The step then stays open too.
// - startsFolded: the step was finished when the panel opened.
// - problem: an open item that the folded line names in red. warning: a point that does not block, in amber.
export type StepFoldInput = { canFold?: boolean; isHeld?: boolean; startsFolded?: boolean; line: string; problem?: string | undefined; warning?: string | undefined };

export function useStepFold({ canFold = true, isHeld = false, startsFolded = false, line, problem, warning }: StepFoldInput): { fold: CardFold | undefined; open: () => void; close: () => void } {
  const [open, setOpen] = useState(!startsFolded || isHeld);
  const held = useRef(isHeld);
  held.current = isHeld;
  // A step that cannot fold now opens, and it stays open when it can fold again.
  const mustOpen = isHeld || !canFold;
  useEffect(() => {
    if (mustOpen && !open) setOpen(true);
  }, [mustOpen, open]);
  const close = useCallback(() => {
    if (!held.current) setOpen(false);
  }, []);
  // For a control in another step that goes to this step.
  const show = useCallback(() => setOpen(true), []);
  return { fold: mustOpen ? undefined : { open, line, problem, warning, toggle: () => setOpen((value) => !value) }, open: show, close };
}
