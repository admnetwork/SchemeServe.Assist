import { coverageOf, type Coverage } from "./coverage";
import type { QuestionUnit } from "./units";

// The FOLLOWS triggers of an Acturis workbook (slice 11 Task 13). The build makes none of them, because Acturis decides
// which questions it sends (follows-not-built, docs/acturis-conventions.md). Each one gets a record with that reason.
//
// A trigger has an id of its own, so its state is apart from the state of its question. A built question can have
// triggers that are not built.

export const TRIGGER_REASON = "trigger left to Acturis";

// unitId is the question of the trigger. id is the key of the record, such as "risk-capture:12/trigger:1".
export type TriggerRecord = { id: string; unitId: string; trigger: string; state: "not-built"; reason: string };

// The id of each trigger of a unit, in the order of unit.triggers.
export function triggerIds(unit: QuestionUnit): string[] {
  return unit.triggers.map((_, index) => `${unit.id}/trigger:${index + 1}`);
}

// One record for each different trigger of each unit, in the order of the units.
export function triggerRecords(units: readonly QuestionUnit[]): TriggerRecord[] {
  return units.flatMap((unit) => triggerIds(unit).map((id, index): TriggerRecord => ({ id, unitId: unit.id, trigger: unit.triggers[index], state: "not-built", reason: TRIGGER_REASON })));
}

// The coverage of the triggers of the units. A trigger with no record is failed, as a unit is.
export function triggerCoverage(units: readonly QuestionUnit[], records: readonly TriggerRecord[]): Coverage {
  return coverageOf(units.flatMap(triggerIds), records.map(({ id, state, reason }) => ({ unitId: id, state, reason })));
}
