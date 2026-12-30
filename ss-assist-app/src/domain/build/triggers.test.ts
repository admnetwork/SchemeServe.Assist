import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits } from "../../../test/acturis-units";
import { triggerCoverage, triggerRecords } from "./triggers";

describe("follows-not-built", () => {
  const units = makeUnits({ question: "Trade" }, { question: "Detail", triggers: ["Trade = Baker", "Trade = Grocer"] }, { question: "Note", triggers: ["Trade = Baker"] });

  it("gives each trigger of each unit a record with an id of its own", () => {
    const reason = "trigger left to Acturis";
    expect(triggerRecords(units)).toEqual([
      { id: "risk-capture:3/trigger:1", unitId: "risk-capture:3", trigger: "Trade = Baker", state: "not-built", reason },
      { id: "risk-capture:3/trigger:2", unitId: "risk-capture:3", trigger: "Trade = Grocer", state: "not-built", reason },
      { id: "risk-capture:4/trigger:1", unitId: "risk-capture:4", trigger: "Trade = Baker", state: "not-built", reason },
    ]);
  });

  it("counts the triggers apart from the questions", () => {
    expect(triggerCoverage(units, triggerRecords(units))).toMatchObject({ total: 3, counts: { "not-built": 3, failed: 0 }, errors: [], blocked: false });
  });

  it("fails a trigger with no record", () => {
    const coverage = triggerCoverage(units, triggerRecords(units).slice(1));
    expect(coverage).toMatchObject({ total: 3, counts: { "not-built": 2, failed: 1 }, blocked: true });
    expect(coverage.open[0].unitId).toBe("risk-capture:3/trigger:1");
  });
});

describe.each(Object.values(ACTURIS_FIXTURES))("the triggers of %s", (file) => {
  const { units } = loadActurisFixture(file);

  it("gives a state to each FOLLOWS text of each answer row", () => {
    const records = triggerRecords(units);
    const inSheet = new Set(units.flatMap((unit) => unit.answerRows.map((row) => [unit.id, row.follows.trim()]).filter(([, text]) => text !== "").map((pair) => JSON.stringify(pair))));
    expect(inSheet.size).toBeGreaterThan(0);
    expect(new Set(records.map((record) => JSON.stringify([record.unitId, record.trigger])))).toEqual(inSheet);
    const coverage = triggerCoverage(units, records);
    expect(coverage).toMatchObject({ total: inSheet.size, counts: { built: 0, merged: 0, "not-built": inSheet.size, failed: 0 }, errors: [], blocked: false });
  });
});
