// Coverage: the state of each source unit of a build. Spec: docs/specs/doing/slice-11-build-from-specification.md,
// "Coverage". Plan: Task 3 (the endorsement load) uses it first. Task 14 extends it for the Acturis build.
//
// Each unit has one state: built, merged into another unit, not built with a reason, or failed with a reason.
// The caller gives the id of every source unit and one record for each unit that it placed. A unit with no record is
// failed. The total of the four states always equals the count of unit ids. A record for an unknown unit, or a second
// record for one unit, is an error, and an error blocks as a failed unit does.

export const UNIT_STATES = ["built", "merged", "not-built", "failed"] as const;
export type UnitState = (typeof UNIT_STATES)[number];

// `reason` is required for not-built and failed. `into` names the unit that holds a merged unit.
export type UnitRecord = { unitId: string; state: UnitState; reason?: string; into?: string };

export type Coverage = {
  total: number;
  counts: Record<UnitState, number>;
  // One record for each unit id, in the order of the ids.
  units: UnitRecord[];
  // Each unit that is not built or failed.
  open: UnitRecord[];
  errors: string[];
  // True while a unit failed or an error exists.
  blocked: boolean;
};

export const COVERAGE_TEXT = {
  notPlaced: "Not placed by the build.",
  noReason: "The unit is not built and has no reason.",
  unknownUnit: (unitId: string) => `A record names the unit ${unitId}, which is not a source unit.`,
  twice: (unitId: string) => `The unit ${unitId} has more than one record. Assist kept the first.`,
} as const;

function hasReason(record: UnitRecord): boolean {
  return record.reason !== undefined && record.reason.trim() !== "";
}

export function coverageOf(unitIds: readonly string[], records: readonly UnitRecord[]): Coverage {
  const known = new Set(unitIds);
  const byUnit = new Map<string, UnitRecord>();
  const errors: string[] = [];
  for (const record of records) {
    if (!known.has(record.unitId)) errors.push(COVERAGE_TEXT.unknownUnit(record.unitId));
    else if (byUnit.has(record.unitId)) errors.push(COVERAGE_TEXT.twice(record.unitId));
    else byUnit.set(record.unitId, record);
  }
  const counts: Record<UnitState, number> = { built: 0, merged: 0, "not-built": 0, failed: 0 };
  const units = unitIds.map((unitId): UnitRecord => {
    const record = byUnit.get(unitId);
    if (!record) return { unitId, state: "failed", reason: COVERAGE_TEXT.notPlaced };
    if ((record.state === "not-built" || record.state === "failed") && !hasReason(record)) return { unitId, state: "failed", reason: COVERAGE_TEXT.noReason };
    return record;
  });
  for (const unit of units) counts[unit.state] += 1;
  const open = units.filter((unit) => unit.state === "not-built" || unit.state === "failed");
  return { total: units.length, counts, units, open, errors, blocked: counts.failed > 0 || errors.length > 0 };
}
