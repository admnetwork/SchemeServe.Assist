import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readActurisWorkbook, type ActurisSource } from "./acturis-read";
import { ANSWER_TYPES, rowAccount } from "./units";
import { readWorkbook } from "./xlsx";

// The two Acturis workbooks in test/fixtures/acturis/ are the approved fixtures (CLAUDE.md, Data rules).
// The counts come from the spec: 190 question rows and 3,402 answer rows in Property Owners, 338 and 29,199 in
// Commercial Combined. The counts do not include the header row.

const PROPERTY_OWNERS = new URL("../../../test/fixtures/acturis/Property Owners.xlsx", import.meta.url);
const COMMERCIAL_COMBINED = new URL("../../../test/fixtures/acturis/Commercial Combined Package.xlsx", import.meta.url);

function load(file: URL): ActurisSource {
  const workbook = readWorkbook(new Uint8Array(readFileSync(file)));
  if (!workbook.ok) throw new Error(`refused: ${workbook.refusal}`);
  const result = readActurisWorkbook(workbook.workbook);
  if (!result.ok) throw new Error(`refused: ${result.refusal}`);
  return result.source;
}

describe("Acturis source units of the fixtures", () => {
  const propertyOwners = load(PROPERTY_OWNERS);
  const commercialCombined = load(COMMERCIAL_COMBINED);

  it("gives 190 question units from 190 rows and 3,402 answer rows in Property Owners", () => {
    expect(propertyOwners.counts).toEqual({ questionRows: 190, answerRows: 3402 });
    expect(propertyOwners.units).toHaveLength(190);
    expect(propertyOwners.failed).toEqual([]);
    expect(propertyOwners.blank).toEqual([]);
    expect(rowAccount(propertyOwners)).toEqual({
      complete: true,
      questionRows: { total: 190, units: 190, failed: 0, blank: 0 },
      answerRows: { total: 3402, units: 3402, failed: 0, blank: 0 },
      problems: [],
    });
  });

  it("gives 338 question units from 338 rows and 29,199 answer rows in Commercial Combined", () => {
    expect(commercialCombined.counts).toEqual({ questionRows: 338, answerRows: 29199 });
    expect(commercialCombined.units).toHaveLength(338);
    expect(commercialCombined.failed).toEqual([]);
    expect(commercialCombined.blank).toEqual([]);
    expect(rowAccount(commercialCombined)).toEqual({
      complete: true,
      questionRows: { total: 338, units: 338, failed: 0, blank: 0 },
      answerRows: { total: 29199, units: 29199, failed: 0, blank: 0 },
      problems: [],
    });
  });

  it("gives each unit a stable id from its Risk capture row, in row order", () => {
    for (const source of [propertyOwners, commercialCombined]) {
      expect(source.units.map((unit) => unit.id)).toEqual(source.units.map((_, index) => `risk-capture:${index + 2}`));
    }
  });

  it("reads the cover of each workbook", () => {
    for (const source of [propertyOwners, commercialCombined]) {
      expect(source.cover.category).toEqual(expect.stringMatching(/\S/));
      expect(source.cover.policyType).toEqual(expect.stringMatching(/\S/));
      expect(source.cover.productTarget).toEqual(expect.stringMatching(/\S/));
    }
  });

  it("gives the part depths 0 to 3 in Property Owners", () => {
    expect([...new Set(propertyOwners.units.map((unit) => unit.depth))].sort()).toEqual([0, 1, 2, 3]);
    for (const unit of propertyOwners.units) expect(unit.partPath).toHaveLength(unit.depth + 1);
  });

  it("gives the repeat limits of the parts", () => {
    const limits = (source: ActurisSource) => new Set(source.units.map((unit) => unit.repeat.max));
    expect([...limits(propertyOwners)].sort((a, b) => a - b)).toEqual([1, 5, 10, 20, 280]);
    expect([...limits(commercialCombined)].sort((a, b) => a - b)).toEqual([1, 3, 4, 8, 10, 12, 20, 30, 40]);
  });

  it("reads every answer type of the spec, and the rows with no type", () => {
    const types = (source: ActurisSource) => new Set(source.units.map((unit) => unit.answerType));
    expect(new Set([...types(propertyOwners), ...types(commercialCombined)])).toEqual(new Set([...ANSWER_TYPES, null]));
    expect(types(propertyOwners)).toEqual(
      new Set([...ANSWER_TYPES.filter((type) => !type.startsWith("Dynamic")), null]),
    );
    expect(types(commercialCombined)).toEqual(new Set([...ANSWER_TYPES.filter((type) => type !== "Date"), null]));
    expect(propertyOwners.units.filter((unit) => unit.answerType === null)).toHaveLength(1);
    expect(commercialCombined.units.filter((unit) => unit.answerType === null)).toHaveLength(4);
  });

  it("gives a trigger to each question that sits under another question", () => {
    for (const source of [propertyOwners, commercialCombined]) {
      for (const unit of source.units) expect(unit.triggers.length > 0).toBe(unit.questionDepth > 0);
    }
  });

  it("keeps one unit for each row of a question text that occurs in many parts, with its part path", () => {
    const sumInsured = commercialCombined.units.filter((unit) => unit.question === "Sum insured");
    expect(new Set(sumInsured.map((unit) => unit.id)).size).toBe(sumInsured.length);
    const paths = new Set(sumInsured.map((unit) => unit.partPath.join(" / ")));
    expect(paths.size).toBeGreaterThan(1);
    for (const unit of sumInsured) expect(unit.partPath).toHaveLength(unit.depth + 1);
  });
});
