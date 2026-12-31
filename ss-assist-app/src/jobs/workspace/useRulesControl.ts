import { useMemo } from "react";
import type { OpenSchemeRef } from "../loop";
import type { LeaveDoor } from "./useLeaveDoor";

// Slice 7 Task 19: with a scheme open, a rules card of Context opens the rules view of that scheme, at Saved or Published. The control is off
// while a loop or a Confirm runs. openRef is undefined while the rules view shows, because the cards then have no Rules control.
export function useRulesControl(openRef: OpenSchemeRef | undefined, rulesOff: boolean, { ask }: LeaveDoor) {
  return useMemo(
    () =>
      openRef
        ? {
            schemeId: openRef.schemeId,
            disabled: rulesOff,
            open: () => {
              if (!rulesOff) ask.current({ to: "rules", scheme: openRef });
            },
          }
        : undefined,
    [openRef, rulesOff, ask],
  );
}
