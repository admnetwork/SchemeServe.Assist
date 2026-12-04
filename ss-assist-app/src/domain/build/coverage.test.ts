import { describe, expect, it } from "vitest";
import { COVERAGE_TEXT, coverageOf } from "./coverage";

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
});
