import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readWorkbook, sheetByName, type Workbook } from "./xlsx";

// The two Acturis workbooks in test/fixtures/acturis/ are the approved fixtures (CLAUDE.md, Data rules).
// Each sheet count includes the header row: Risk capture has 190 question rows in Property Owners and 338 in
// Commercial Combined. The answer sheets have 3,402 and 29,199 rows.

function load(file: string): Workbook {
  const bytes = new Uint8Array(readFileSync(new URL(`../../../test/fixtures/acturis/${file}`, import.meta.url)));
  const result = readWorkbook(bytes);
  if (!result.ok) throw new Error(`refused: ${result.refusal} ${result.reason}`);
  return result.workbook;
}

function counts(workbook: Workbook): [string, number][] {
  return workbook.sheets.map((sheet) => [sheet.name, sheet.rows.length]);
}

const HEADER = ["PART_MIN_INSTANCES", "PART_MAX_INSTANCES", "PART", "QUESTION", "AVAILABLE_ANSWERS", "ANSWER_DATA_TYPE", "FOLLOWS"];

describe("Acturis fixtures", () => {
  it("reads every sheet of Property Owners", () => {
    const workbook = load("Property Owners.xlsx");
    expect(counts(workbook)).toEqual([
      ["Cover", 13],
      ["Risk capture", 191],
      ["Risk capture with answers", 3403],
    ]);
    expect(sheetByName(workbook, "Risk capture")?.rows[0].cells).toEqual(HEADER);
    expect(sheetByName(workbook, "Risk capture with answers")?.rows[0].cells).toEqual(HEADER);
  });

  it("reads every sheet of Commercial Combined", () => {
    const workbook = load("Commercial Combined Package.xlsx");
    expect(counts(workbook)).toEqual([
      ["Cover", 13],
      ["Risk capture", 339],
      ["Risk capture with answers", 29200],
      ["Risk Capture with ABI", 29200],
    ]);
    expect(sheetByName(workbook, "Risk capture")?.rows[0].cells).toEqual(HEADER);
  });

  it("keeps the leading spaces that give the nesting", () => {
    const rows = sheetByName(load("Property Owners.xlsx"), "Risk capture")!.rows.slice(1);
    const indents = new Set(
      rows.flatMap((row) => [row.cells[2] ?? "", row.cells[3] ?? ""]).map((text) => text.length - text.trimStart().length),
    );
    // Depth steps of six spaces, to depth 3.
    expect([...indents].sort((a, b) => a - b)).toEqual(expect.arrayContaining([0, 6, 12, 18]));
    for (const indent of indents) expect(indent % 6).toBe(0);
  });
});
