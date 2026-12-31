import type { ReadBackRow } from "../../domain/proposal";
import type { RecordWrite } from "../../domain/change/write-steps";

// What a step did to the record where it stopped (slice 15 Task 12). "not run" sent nothing to the record. "outcome
// unknown" may have written it. "failed" with read-back rows wrote it, but it does not read back as planned. Each other
// "failed" is a refusal of SchemeServe, with no write. A step can give the write itself, when it knows better.
export function stopWrite(stop: { state: "not run" | "failed" | "outcome unknown"; rows?: ReadBackRow[]; write?: RecordWrite }): RecordWrite {
  if (stop.write !== undefined) return stop.write;
  if (stop.state === "not run") return "not written";
  if (stop.state === "outcome unknown") return "unknown";
  return stop.rows ? "differs" : "not written";
}
