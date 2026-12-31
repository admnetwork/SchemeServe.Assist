import type { ReadEndorsementFile } from "../../domain/build/endorsements/file";
import type { LoadReview, LoadTarget } from "../../domain/build/endorsements/load";
import type { Source, StepState } from "../../domain/proposal";
import type { EndorsementLoadReport } from "./endorsement-steps";

// The states of an endorsement load (slice 11 Tasks 3 and 4). useEndorsementLoad.ts reads the file, and useEndorsementWrite.ts makes the run.

// The run of the load, Task 4.
export type EndorsementLoadRunState =
  | { status: "idle" }
  | { status: "running"; done?: number; total?: number }
  | { status: "finished"; state: StepState; message?: string; report: EndorsementLoadReport }
  | { status: "refused"; reason: string }
  // An unexpected error during the run. The step may have run, so the load stays locked, as after "finished".
  | { status: "error"; reason: string };

export type EndorsementLoadRunView = { state: EndorsementLoadRunState; off: boolean; onConfirm: (review: LoadReview) => void };

export type EndorsementLoadState =
  | { status: "idle" }
  | { status: "reading"; fileName: string }
  | { status: "failed"; reason: string }
  | { status: "ready"; loadId: number; fileName: string; text: string; read: ReadEndorsementFile; target: LoadTarget; sources: Source[] };

// Where "Load endorsements" shows: an open scheme, in a session that can write.
// While another run is in progress it shows, but it is off.
export function endorsementLoadEntry({ readOnly, schemeOpen, busy }: { readOnly: boolean; schemeOpen: boolean; busy: boolean }): "hidden" | "off" | "on" {
  if (readOnly || !schemeOpen) return "hidden";
  return busy ? "off" : "on";
}

// The work of the person that a run of the load holds: the run, or its result.
export const runWork = ({ status }: EndorsementLoadRunState): "running" | "ended" | undefined => (status === "running" ? "running" : status === "finished" || status === "error" ? "ended" : undefined);
