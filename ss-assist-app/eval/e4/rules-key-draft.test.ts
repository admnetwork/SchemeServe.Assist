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
  for (const ref of ["Q12", "Q13", "Q14", "Q15", "P8", "P10", "P12", "P13", "P15", "P16", "P17", "P18", "P19", "P23", "P26", "P27", "P28", "C6"]) {
    const { cells } = rows.find((unit) => unit.cells[0] === ref)!;
    expect(keyRow(ref), ref).toContain(cells.at(-1));
  }
  expect(KEY).toContain("Any No answer to these declarations should refer, except where stated as a decline in the rules section.");
});

it("has each row of the rating guide that refers", () => {
  const own = rows.filter(({ sectionTitle, cells }) => /^6\.[1-7] /.test(sectionTitle) && !sectionTitle.startsWith("6.2 ") && /\brefer/i.test(cells.join(" ")));
  expect(own.length).toBeGreaterThan(10);
  for (const { sectionTitle, cells, text } of own) expect(keyRow(`${sectionTitle.slice(0, 3)} | ${cells[0]}`), text).toBeDefined();
  // Section 6.2 has one row for the column of non-standard construction.
  for (const name of ["Non-standard construction", "Block of flats", "Other"]) expect(keyRow(`6.2 | ${name}`), name).toBeDefined();
  for (const section of ["6.9", "6.10"]) expect(KEY).toContain(`| ${section} | `);
});

it("names each endorsement in the text about who adds it", () => {
  const text = KEY.slice(KEY.indexOf("Who adds each endorsement:"), KEY.indexOf("## Notes of questions"));
  for (const { cells } of inSection("8.1 ")) expect(text).toContain(cells[1]!.replace("Apply ", ""));
});

it("names the rows that disagree", () => {
  const text = KEY.slice(KEY.indexOf("## Rows that disagree"), KEY.indexOf("## Questions for the underwriter"));
  for (const words of ["R3 and DCL4", "R3 and DCL3", "R19 and section 6.7", "R20 and the note of C6"]) expect(text).toContain(words);
});
