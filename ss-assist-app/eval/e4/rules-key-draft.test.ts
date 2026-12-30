import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { startMatch } from "../../src/domain/build/rules/match";
import { referenceOf } from "../../src/domain/build/rules/record";
import { loadE4 } from "./build";

// The draft key for the rules (slice 18 Task 14) names each row that an underwriter must check, in the words of the specification.

const KEY = readFileSync(new URL("rules-key-draft.md", import.meta.url), "utf8");
const rows = [...startMatch(loadE4().sections).units.values()].map(({ unit }) => unit).filter(({ source }) => source === "row");
const inSection = (start: string) => rows.filter(({ sectionTitle }) => sectionTitle.startsWith(start));
const keyRow = (start: string) => KEY.split("\n").find((line) => line.startsWith(`| ${start} |`));

it("says that nobody approved it", () => {
  expect(KEY).toContain("**This key is a draft. Nobody approved it.**");
});

it.each([["7.1 ", 22], ["7.2 ", 12]] as const)("has each row of section %s, with its text", (section, count) => {
  const own = inSection(section);
  expect(own).toHaveLength(count);
  for (const unit of own) expect(keyRow(referenceOf(unit)!), unit.text).toContain(unit.cells[1]);
});

it("has each trigger of section 8.1, with its endorsement", () => {
  const own = inSection("8.1 ");
  expect(own).toHaveLength(10);
  for (const { cells } of own) expect(keyRow(cells[1]!.replace("Apply ", "")), cells[0]).toContain(cells[0]);
});

it("has the notes of the questions that hold a rule", () => {
  for (const ref of ["P8", "P10", "P18", "P19", "P23", "P26"]) {
    const { cells } = rows.find((unit) => unit.cells[0] === ref)!;
    expect(keyRow(ref), ref).toContain(cells.at(-1));
  }
});
