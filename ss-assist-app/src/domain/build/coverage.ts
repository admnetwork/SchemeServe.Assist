// Coverage: the state of each source unit of a build. Spec: docs/specs/doing/slice-11-build-from-specification.md,
// "Coverage". Plan: Task 3 (the endorsement load) uses it first. Task 14 extends it for the Acturis build.
//
// Each unit has one state: built, merged into another unit, not built with a reason, or failed with a reason.
// The caller gives the id of every source unit and one record for each unit that it placed. A unit with no record is
// failed. The total of the four states always equals the count of unit ids. A unit id that occurs again, a record for an
// unknown unit, and a second record for one unit are errors, and an error blocks as a failed unit does.
//
// A merged unit is the same as another built unit. So its record must lead to a built unit, in one step or through other
// merged units. If not, no question holds the unit, and it is failed.

export const UNIT_STATES = ["built", "merged", "not-built", "failed"] as const;
export type UnitState = (typeof UNIT_STATES)[number];

// `reason` is required for not-built and failed. `into` names the unit that holds a merged unit.
export type UnitRecord = { unitId: string; state: UnitState; reason?: string; into?: string };

// Why the ids and the records do not agree:
// - repeated-unit: the source has the unit id more than one time.
// - unknown-unit: a record names a unit that is not a source unit.
// - twice: a unit has more than one record. The first one applies.
export type CoverageErrorKind = "repeated-unit" | "unknown-unit" | "twice";
export type CoverageError = { kind: CoverageErrorKind; unitId: string };

export type Coverage = {
  total: number;
  counts: Record<UnitState, number>;
  // One record for each unit id, in the order of the ids.
  units: UnitRecord[];
  // Each unit that is not built or failed.
  open: UnitRecord[];
  errors: CoverageError[];
  // True while a unit failed or an error exists.
  blocked: boolean;
};

// The reasons that coverageOf gives. Each one is a fault of the caller, and the person can see it.
export const COVERAGE_TEXT = {
  notPlaced: "Assist has a fault: this item was not placed by the build.",
  noReason: "Assist has a fault: it did not build this item, and it gave no reason.",
  mergedNowhere: "Assist has a fault: it merged this item into another item, but did not name that item.",
  mergedIntoItself: "Assist has a fault: it merged this item into itself.",
  mergedIntoUnknown: "Assist has a fault: it merged this item into an item that is not in the source.",
  mergedNotHeld: "Assist has a fault: it merged this item into an item that is not built.",
} as const;

function hasReason(record: UnitRecord): boolean {
  return record.reason !== undefined && record.reason.trim() !== "";
}

function noCounts(): Record<UnitState, number> {
  return { built: 0, merged: 0, "not-built": 0, failed: 0 };
}

// The merged units that lead to a built unit. The search starts at the built units, so it never enters a loop.
function heldUnits(records: Iterable<UnitRecord>): Set<string> {
  const mergedInto = new Map<string, string[]>();
  const reached: string[] = [];
  for (const { unitId, state, into } of records) {
    if (state === "built") reached.push(unitId);
    if (state !== "merged" || into === undefined) continue;
    const units = mergedInto.get(into) ?? [];
    units.push(unitId);
    mergedInto.set(into, units);
  }
  const held = new Set<string>();
  // The loop also visits each unit that it adds to the list.
  for (const unitId of reached) {
    for (const merged of mergedInto.get(unitId) ?? []) {
      held.add(merged);
      reached.push(merged);
    }
  }
  return held;
}

function mergeFault({ unitId, into }: UnitRecord, known: ReadonlySet<string>): string {
  if (into === undefined) return COVERAGE_TEXT.mergedNowhere;
  if (into === unitId) return COVERAGE_TEXT.mergedIntoItself;
  return known.has(into) ? COVERAGE_TEXT.mergedNotHeld : COVERAGE_TEXT.mergedIntoUnknown;
}

export function coverageOf(unitIds: readonly string[], records: readonly UnitRecord[]): Coverage {
  const known = new Set<string>();
  const repeated = new Set<string>();
  for (const unitId of unitIds) (known.has(unitId) ? repeated : known).add(unitId);
  const byUnit = new Map<string, UnitRecord>();
  const errors = [...repeated].map((unitId): CoverageError => ({ kind: "repeated-unit", unitId }));
  for (const record of records) {
    if (!known.has(record.unitId)) errors.push({ kind: "unknown-unit", unitId: record.unitId });
    else if (byUnit.has(record.unitId)) errors.push({ kind: "twice", unitId: record.unitId });
    else byUnit.set(record.unitId, record);
  }
  const held = heldUnits(byUnit.values());
  const counts = noCounts();
  const units = unitIds.map((unitId): UnitRecord => {
    const record = byUnit.get(unitId);
    if (!record) return { unitId, state: "failed", reason: COVERAGE_TEXT.notPlaced };
    if ((record.state === "not-built" || record.state === "failed") && !hasReason(record)) return { unitId, state: "failed", reason: COVERAGE_TEXT.noReason };
    if (record.state === "merged" && !held.has(unitId)) return { unitId, state: "failed", reason: mergeFault(record, known) };
    return record;
  });
  for (const unit of units) counts[unit.state] += 1;
  const open = units.filter((unit) => unit.state === "not-built" || unit.state === "failed");
  return { total: units.length, counts, units, open, errors, blocked: counts.failed > 0 || errors.length > 0 };
}

// The counts of one part of the source, such as a part of a workbook. path gives the names from the top part to the part.
export type PartCount = { path: string[]; total: number; counts: Record<UnitState, number> };

// The counts of each part, in the order of first use. Two units with the same path are in the same part.
export function countParts<Unit extends { state: UnitState }>(units: readonly Unit[], pathOf: (unit: Unit) => readonly string[]): PartCount[] {
  const parts = new Map<string, PartCount>();
  // The units of one question give the same array, so most units need no text key.
  const byArray = new Map<readonly string[], PartCount>();
  for (const unit of units) {
    const path = pathOf(unit);
    let part = byArray.get(path);
    if (part === undefined) {
      const key = JSON.stringify(path);
      part = parts.get(key) ?? { path: [...path], total: 0, counts: noCounts() };
      parts.set(key, part);
      byArray.set(path, part);
    }
    part.total += 1;
    part.counts[unit.state] += 1;
  }
  return [...parts.values()];
}
