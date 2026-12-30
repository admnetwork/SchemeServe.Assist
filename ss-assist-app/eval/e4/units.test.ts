import { describe, expect, it } from "vitest";
import { specUnits } from "../../src/domain/build/rules/units";
import { loadE4 } from "./build";

// The units of the specification of E4 (slice 18 Task 4). src/ must not import from eval/, so this test is here.

const { sections } = loadE4();
const { units, leftOut } = specUnits(sections);
const rowsOf = (title: string) => units.filter((unit) => unit.source === "row" && unit.sectionTitle === title);

describe("specUnits", () => {
  it.each([
    ["7.1 Referral Rules", 22, "R1", "R22"],
    ["7.2 Decline Rules", 12, "DCL1", "DCL12"],
    ["8. Endorsements", 10, "0001", "0010"],
  ])("gives each row of %s", (title, count, first, last) => {
    const rows = rowsOf(title);
    expect(rows).toHaveLength(count);
    expect([rows[0]!.cells[0], rows.at(-1)!.cells[0]]).toEqual([first, last]);
  });

  it("gives the 6 warnings and the 10 triggers of the endorsements", () => {
    expect(rowsOf("7.3 Validation Warnings")).toHaveLength(6);
    expect(rowsOf("8.1 Endorsement Trigger Rules").map(({ cells }) => cells[1])).toEqual(["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010"].map((id) => `Apply ${id}`));
  });

  it.each([
    ["P8", "Referral over 50%; decline over 75% unless agreed"],
    ["P10", "Referral over 5 storeys"],
    ["P18", "No triggers referral"],
    ["P19", "No triggers referral"],
    ["P23", "No triggers referral if buildings SI exceeds GBP 1,000,000"],
    ["P26", "No triggers endorsement and referral"],
  ])("has the note of %s in a unit", (ref, note) => {
    expect(rowsOf("5.3 Property Schedule").filter(({ cells }) => cells[0] === ref).map(({ cells, header }) => cells[header.indexOf("Notes")])).toEqual([note]);
  });

  it("has the rules in the text under a table", () => {
    expect(units.filter(({ text }) => text.startsWith("Any No answer to these declarations should refer")).map(({ source }) => source)).toEqual(["text"]);
  });

  it("gives each unit its own id, and has each word in a unit or in a left-out item", () => {
    expect(new Set(units.map(({ id }) => id)).size).toBe(units.length);
    const places = [...units, ...leftOut].sort((a, b) => a.start - b.start);
    const noSpaces = (texts: string[]) => texts.join("").replace(/\s/g, "");
    expect(noSpaces(places.map(({ text }) => text))).toBe(noSpaces(sections.map(({ text }) => text)));
  });
});
