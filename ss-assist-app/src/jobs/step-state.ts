import type { StepState } from "../domain/proposal";

// The words of the state of a step after a run. The import and the endorsement load show them.
export const STEP_STATE_TEXT: Readonly<Record<StepState, string>> = {
  done: "Done",
  failed: "Failed",
  held: "Held",
  "not run": "Not run",
  "outcome unknown": "Outcome unknown",
};
