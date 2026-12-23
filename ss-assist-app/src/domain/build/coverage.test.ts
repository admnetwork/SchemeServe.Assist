import { describe, expect, it } from "vitest";
import { COVERAGE_TEXT, countParts, coverageOf, type UnitRecord } from "./coverage";

// Coverage of the source units of a build. Spec: docs/specs/doing/slice-11-build-from-specification.md, "Coverage".
// Plan: Task 3 (the endorsement load) and Task 14.

describe("coverageOf", () => {
  it("counts each state, and the total equals the unit count", () => {
    const coverage = coverageOf(
      ["u1", "u2", "u3", "u4"],
      [
        { unitId: "u1", state: "built" },
        { unitId: "u2", state: "not-built", reason: "Exists on the scheme." },
        { unitId: "u3", state: "failed", reason: "Unknown insurer." },
        { unitId: "u4", state: "merged", reason: "Same as u1.", into: "u1" },
      ],
    );
    expect(coverage.total).toBe(4);
    expect(coverage.counts).toEqual({ built: 1, merged: 1, "not-built": 1, failed: 1 });
    expect(coverage.errors).toEqual([]);
    expect(coverage.blocked).toBe(true);
    expect(coverage.open.map((unit) => unit.unitId)).toEqual(["u2", "u3"]);
  });

  it("keeps the order of the unit ids", () => {
    const coverage = coverageOf(["b", "a"], [
      { unitId: "a", state: "built" },
      { unitId: "b", state: "built" },
    ]);
    expect(coverage.units.map((unit) => unit.unitId)).toEqual(["b", "a"]);
    expect(coverage.blocked).toBe(false);
  });

  it("gives a unit with no record the state failed, not placed by the build", () => {
    const coverage = coverageOf(["u1", "u2"], [{ unitId: "u1", state: "built" }]);
    expect(coverage.units[1]).toEqual({ unitId: "u2", state: "failed", reason: COVERAGE_TEXT.notPlaced });
    expect(coverage.counts.failed).toBe(1);
    expect(coverage.blocked).toBe(true);
  });

  it("fails a not built or failed unit that has no reason", () => {
    const coverage = coverageOf(["u1", "u2"], [
      { unitId: "u1", state: "not-built" },
      { unitId: "u2", state: "failed", reason: "  " },
    ]);
    expect(coverage.units).toEqual([
      { unitId: "u1", state: "failed", reason: COVERAGE_TEXT.noReason },
      { unitId: "u2", state: "failed", reason: COVERAGE_TEXT.noReason },
    ]);
  });

  it("reports a record of an unknown unit and a second record of a unit as errors, and blocks", () => {
    const coverage = coverageOf(["u1"], [
      { unitId: "u1", state: "built" },
      { unitId: "u1", state: "failed", reason: "Again." },
      { unitId: "x9", state: "built" },
    ]);
    expect(coverage.units).toEqual([{ unitId: "u1", state: "built" }]);
    expect(coverage.total).toBe(1);
    expect(coverage.errors).toEqual([COVERAGE_TEXT.twice("u1"), COVERAGE_TEXT.unknownUnit("x9")]);
    expect(coverage.blocked).toBe(true);
  });

  it("gives zero counts for no units", () => {
    const coverage = coverageOf([], []);
    expect(coverage).toEqual({ total: 0, counts: { built: 0, merged: 0, "not-built": 0, failed: 0 }, units: [], open: [], errors: [], blocked: false });
  });

  it("reports a unit id that the source has more than one time, and blocks", () => {
    const coverage = coverageOf(["u1", "u1", "u1", "u2"], [{ unitId: "u1", state: "built" }, { unitId: "u2", state: "built" }]);
    expect(coverage.total).toBe(4);
    expect(coverage.errors).toEqual([COVERAGE_TEXT.repeatedId("u1")]);
    expect(coverage.blocked).toBe(true);
  });
});

describe("a merged unit", () => {
  const merged = (unitId: string, into?: string): UnitRecord => ({ unitId, state: "merged", ...(into === undefined ? {} : { into }) });
  const built = (unitId: string): UnitRecord => ({ unitId, state: "built" });
  // The state of each unit, and the reason of each failed unit. The units have the order of the records.
  const states = (...records: UnitRecord[]) => coverageOf(records.map((record) => record.unitId), records).units.map((unit) => unit.reason ?? unit.state);

  it("stays merged when it names a built unit, before or after it", () => {
    expect(states(merged("a", "b"), built("b"), merged("c", "b"))).toEqual(["merged", "built", "merged"]);
  });

  it("stays merged in a chain that ends at a built unit", () => {
    expect(states(merged("a", "b"), merged("b", "c"), built("c"))).toEqual(["merged", "merged", "built"]);
  });

  it("fails when it names no unit, itself, or a unit that the source does not have", () => {
    expect(states(merged("a"), merged("b", "b"), merged("c", "x9"))).toEqual([COVERAGE_TEXT.mergedNowhere, COVERAGE_TEXT.mergedIntoItself, COVERAGE_TEXT.mergedIntoUnknown("x9")]);
  });

  it("fails when the unit that it names is failed, not built, or has no record", () => {
    const records: UnitRecord[] = [merged("a", "f"), { unitId: "f", state: "failed", reason: "Bad." }, merged("b", "n"), { unitId: "n", state: "not-built", reason: "Left out." }, merged("c", "none")];
    const coverage = coverageOf([...records.map((record) => record.unitId), "none"], records);
    expect(coverage.units.map((unit) => unit.state)).toEqual(["failed", "failed", "failed", "not-built", "failed", "failed"]);
    expect([0, 2, 4].map((index) => coverage.units[index].reason)).toEqual(["f", "n", "none"].map(COVERAGE_TEXT.mergedNotHeld));
    expect(coverage.counts).toEqual({ built: 0, merged: 0, "not-built": 1, failed: 5 });
    expect(coverage.blocked).toBe(true);
  });

  it("fails each unit of a chain that ends at a failed unit", () => {
    expect(states(merged("a", "b"), merged("b", "c"), { unitId: "c", state: "failed", reason: "Bad." })).toEqual([COVERAGE_TEXT.mergedNotHeld("b"), COVERAGE_TEXT.mergedNotHeld("c"), "Bad."]);
  });

  it("fails each unit of a loop, and each unit that leads to the loop", () => {
    expect(states(merged("a", "b"), merged("b", "c"), merged("c", "b"))).toEqual([COVERAGE_TEXT.mergedNotHeld("b"), COVERAGE_TEXT.mergedNotHeld("c"), COVERAGE_TEXT.mergedNotHeld("b")]);
  });
});

describe("countParts", () => {
  it("counts the states of each part in the order of first use, and the totals equal the total of the coverage", () => {
    const paths: Record<string, string[]> = { u1: ["P"], u2: ["P", "Money"], u3: ["P"], u4: ["P", "Money"], u5: [] };
    const coverage = coverageOf(Object.keys(paths), [
      { unitId: "u1", state: "built" },
      { unitId: "u2", state: "not-built", reason: "Left out." },
      { unitId: "u3", state: "merged", into: "u1" },
      { unitId: "u5", state: "built" },
    ]);
    const parts = countParts(coverage.units, (unit) => paths[unit.unitId]);
    expect(parts).toEqual([
      { path: ["P"], total: 2, counts: { built: 1, merged: 1, "not-built": 0, failed: 0 } },
      { path: ["P", "Money"], total: 2, counts: { built: 0, merged: 0, "not-built": 1, failed: 1 } },
      { path: [], total: 1, counts: { built: 1, merged: 0, "not-built": 0, failed: 0 } },
    ]);
    expect(parts.reduce((sum, part) => sum + part.total, 0)).toBe(coverage.total);
  });
});
