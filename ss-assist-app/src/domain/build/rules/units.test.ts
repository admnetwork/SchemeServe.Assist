import { describe, expect, it } from "vitest";
import { divideText } from "../spec-divide";
import { specBlocks } from "../spec-rule-text";
import { specSections, type SpecSection } from "../spec-sections";
import { specUnits } from "./units";

// The units of a specification (slice 18 Task 4). Synthetic values only.

const unitsOf = (text: string) => specUnits(specSections(text));
const textsOf = (text: string) => unitsOf(text).units.map((unit) => unit.text);
const idOf = (text: string, words: string) => unitsOf(text).units.find((unit) => unit.text.includes(words))!.id;
const noSpaces = (text: string) => text.replace(/\s/g, "");

const KENNEL = `# Kennel scheme

## 1. Dogs

| Ref | Question | Notes |
| --- | --- | --- |
| K1 | Number of dogs | Refer over 20 dogs |
| K2 | Name of the kennel | |

Any dog that bites should refer.

## 2. Refer
### 2.1 Referral rules

Refer these risks:

| Rule | Trigger |
| :-- | --: |
| R1 | Two \\| more kennels |
| R2 | A cattery |

- Refer a kennel near a school
  - also a nursery
- Refer a kennel with no vet
`;

describe("specUnits", () => {
  it("gives one unit for each row, each item, and each paragraph, with its section and its words", () => {
    expect(unitsOf(KENNEL).units.map(({ sectionTitle, source, text }) => [sectionTitle, source, text])).toEqual([
      ["1. Dogs", "row", "| K1 | Number of dogs | Refer over 20 dogs |"],
      ["1. Dogs", "row", "| K2 | Name of the kennel | |"],
      ["1. Dogs", "text", "Any dog that bites should refer."],
      ["2. Refer", "text", "## 2. Refer"],
      ["2.1 Referral rules", "text", "Refer these risks:"],
      ["2.1 Referral rules", "row", "| R1 | Two \\| more kennels |"],
      ["2.1 Referral rules", "row", "| R2 | A cattery |"],
      ["2.1 Referral rules", "item", "- Refer a kennel near a school"],
      ["2.1 Referral rules", "item", "- also a nursery"],
      ["2.1 Referral rules", "item", "- Refer a kennel with no vet"],
    ]);
  });

  it("gives each row its cells and the header of its table", () => {
    const [first, second] = unitsOf(KENNEL).units;
    expect(first).toMatchObject({ header: ["Ref", "Question", "Notes"], cells: ["K1", "Number of dogs", "Refer over 20 dogs"] });
    expect(second!.cells).toEqual(["K2", "Name of the kennel", ""]);
    expect(unitsOf(KENNEL).units.find(({ text }) => text.includes("R1"))!.cells).toEqual(["R1", "Two \\| more kennels"]);
  });

  it("gives each row of a table with no header line, because code cannot tell a header from a rule", () => {
    const { units } = unitsOf("1. Rules\nR1 | Refer a cat\nR2 | Refer a dog\n");
    expect(units.map(({ cells, header }) => [cells, header])).toEqual([
      [["R1", "Refer a cat"], []],
      [["R2", "Refer a dog"], []],
    ]);
  });

  it("gives each table its own header when an empty line is between two tables", () => {
    const { units, leftOut } = unitsOf("## 7. Referral rules\n| Ref | T |\n|---|---|\n| R1 | cat |\n\n| Ref | Who | Level |\n|---|---|---|\n| R9 | UW | 2 |\n");
    expect(units.map(({ cells, header }) => [cells, header])).toEqual([
      [["R1", "cat"], ["Ref", "T"]],
      [["R9", "UW", "2"], ["Ref", "Who", "Level"]],
    ]);
    expect(leftOut.filter(({ reason }) => reason === "header")).toHaveLength(2);
  });

  it("keeps each row of one table with a line between its rows", () => {
    const { units } = unitsOf("1. Rules\n| Ref | T |\n|---|---|\n| R1 | cat |\n|---|---|\n| R2 | dog |\n|---|---|\n| R3 | wolf |\n");
    expect(units.map(({ cells, header }) => [cells[0], header])).toEqual([["R1", ["Ref", "T"]], ["R2", ["Ref", "T"]], ["R3", ["Ref", "T"]]]);
  });

  it("keeps each row when a line and an empty line are between the rows", () => {
    const { units } = unitsOf("1. Rules\n| Ref | T |\n|---|---|\n| R1 | cat |\n|---|---|\n\n| R2 | dog |\n|---|---|\n\n| R3 | cow |\n|---|---|\n");
    expect(units.map(({ cells, header }) => [cells[0], header])).toEqual([["R1", ["Ref", "T"]], ["R2", ["Ref", "T"]], ["R3", ["Ref", "T"]]]);
  });

  it("does not join a bold title to the text under it", () => {
    expect(textsOf("**1. Dogs that bite**\nand cats that bite\n")).toEqual(["and cats that bite"]);
  });

  it("has both lines of a numbered rule that goes on in the next line, and each word one time", () => {
    const text = "1. Decline if the dog bites\nand has no vet\n2. Cats\nRefer a cat.\n";
    const { units, leftOut } = unitsOf(text);
    expect(units.map((unit) => unit.text)).toEqual(["1. Decline if the dog bites\nand has no vet", "Refer a cat."]);
    expect(noSpaces([...units, ...leftOut].sort((a, b) => a.start - b.start).map((place) => place.text).join(""))).toBe(noSpaces(text));
  });

  it("has each word of the text in one unit or in one left-out item, in both cases at its place", () => {
    const text = `# submission.docx\n\n## Metadata\n- Author=Synth\n\n${KENNEL}\nPage 2\n\n![](x.png)\n| | |\n`;
    const { units, leftOut } = unitsOf(text);
    const places = [...units, ...leftOut].sort((a, b) => a.start - b.start);
    expect(noSpaces(places.map((place) => place.text).join(""))).toBe(noSpaces(text));
    expect(places.filter((place) => text.slice(place.start, place.end) !== place.text)).toEqual([]);
    const count = (reason: string) => leftOut.filter((item) => item.reason === reason).length;
    expect({ file: count("file"), title: count("title"), header: count("header"), line: count("line"), page: count("page"), empty: count("empty") }).toEqual({ file: 3, title: 3, header: 2, line: 2, page: 1, empty: 2 });
  });

  it("keeps a bold line, and a title with nothing under it, because each one can be a rule", () => {
    expect(textsOf("1. Rules\n**Refer all cats**\nThey bite.\n")).toEqual(["**Refer all cats**", "They bite."]);
    expect(textsOf("1. Refer a cat\n2. Refer a dog\n")).toEqual(["1. Refer a cat", "2. Refer a dog"]);
    expect(textsOf("# submission.docx\n\n## 1. Refer a cat\n## 2. Dogs\nRefer a dog.\n")).toEqual(["## 1. Refer a cat", "Refer a dog."]);
  });

  it("gives nothing for no section", () => {
    expect(specUnits([])).toEqual({ units: [], leftOut: [] });
  });
});

describe("the id of a unit", () => {
  it("stays the same when other text, the number of the section, or the spaces change", () => {
    const id = idOf(KENNEL, "R2");
    expect(id).toMatch(/^unit-[0-9a-f]{8}$/);
    const changed = KENNEL.replace("2.1 Referral", "2.4 Referral").replace("| K2 | Name of the kennel | |\n", "").replace("| R2 | A cattery |", "|R2|  A   cattery  |");
    expect(idOf(changed, "R2")).toBe(id);
    expect(idOf(KENNEL.replace("A cattery", "A stable"), "R2")).not.toBe(id);
  });

  it("gives two identical texts two units, and the later one has a number in its id", () => {
    const { units } = unitsOf("1. Cats\n| A | B |\n| - | - |\n| Other | Refer |\n\n2. Dogs\n| A | B |\n| - | - |\n| Other | Refer |\n| Other | Refer |\n");
    const [first] = units;
    expect(units.map(({ id, sectionTitle }) => [id, sectionTitle])).toEqual([
      [first!.id, "1. Cats"],
      [`${first!.id}-2`, "2. Dogs"],
      [`${first!.id}-3`, "2. Dogs"],
    ]);
  });
});

// The sections of a text with no heading (spec-divide.ts). The person can get other cuts in the next build, and the matches of slice 18 use
// the ids.
describe("specUnits, for a divided text", () => {
  const TEXT = [
    "The owner gives a name and an address.",
    "**Dogs**",
    "Each dog needs a breed.\nThe owner gives the age too.",
    "- Refer a kennel near a school\n  and near a nursery\n- Refer a kennel with no vet\n\n  Ask for the reason.",
    "The next words go on",
    "after an empty line.",
    "| Ref | Question |\n| --- | --- |\n| K1 | Number of dogs |\n| K2 | Breed |",
    "| Rule | Trigger |\n| --- | --- |\n| R1 | Over 20 dogs |",
    "Refer a kennel with no vet.",
    "Refer a kennel with no vet.",
    "Each dog needs a breed. Refer over 20 dogs.",
  ].join("\n\n");

  function sectionsAt(cuts: readonly number[], titleOf = (index: number) => `Made title ${index + 1}`): SpecSection[] {
    const starts = [0, ...cuts];
    return starts.map((start, index) => ({ id: `section-${index + 1}`, title: titleOf(index), start, end: starts[index + 1] ?? TEXT.length, text: TEXT.slice(start, starts[index + 1]), isMadeTitle: true as const }));
  }
  const unitsAt = (cuts: readonly number[]) => specUnits(sectionsAt(cuts)).units.map(({ id, text, source, cells, header }) => ({ id, text, source, cells, header }));
  // The starts of the blocks that are not inside a table.
  const blocks = specBlocks(TEXT, "");
  const starts = blocks.filter(({ kind, start }) => start > 0 && kind !== "line" && kind !== "row").map(({ start }) => TEXT.lastIndexOf("\n", start) + 1);

  it("gives the same units for each way to cut at the starts of blocks", () => {
    const whole = unitsAt([]);
    expect(starts.length).toBeGreaterThan(8);
    for (const cut of starts) expect(unitsAt([cut])).toEqual(whole);
    expect(unitsAt(starts)).toEqual(whole);
    expect(unitsAt(starts.filter((_, index) => index % 2 === 0))).toEqual(unitsAt(starts.filter((_, index) => index % 2 === 1)));
  });

  it("never takes a made title for a unit or for a part of one, also when a line has the same words", () => {
    const { units, leftOut } = specUnits(sectionsAt(starts, () => "Refer a kennel with no vet."));
    expect(units.map(({ text }) => text)).toEqual(unitsAt([]).map(({ text }) => text));
    expect(leftOut.filter(({ reason }) => reason === "title")).toEqual([]);
    expect(specUnits(sectionsAt(starts)).units.filter(({ text }) => text.includes("Made title"))).toEqual([]);
  });

  it("gives complete units with their own ids after a cut at the end of a sentence", () => {
    const text = `${TEXT}\n\nAsk the name. Ask the name. Ask the age.`;
    const quote = (words: string, title: string) => ({ quote: words, title });
    const { sections } = divideText(text, [quote("The owner gives a name", "Owner"), quote("Refer over 20 dogs", "Rule"), quote("Ask the age", "Age")]);
    expect(sections.map(({ title }) => title)).toEqual(["Owner", "Rule", "Age"]);
    const { units, leftOut } = specUnits(sections);
    expect(new Set(units.map(({ id }) => id)).size).toBe(units.length);
    const places = [...units, ...leftOut].sort((a, b) => a.start - b.start);
    expect(noSpaces(places.map((place) => place.text).join(""))).toBe(noSpaces(text));
    expect(places.filter((place) => text.slice(place.start, place.end) !== place.text)).toEqual([]);
  });
});
