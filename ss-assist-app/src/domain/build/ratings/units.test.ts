import { describe, expect, it } from "vitest";
import { shedSections } from "../../../../test/rating-read";
import { specUnits } from "../rules/units";
import { specSections } from "../spec-sections";
import { MAX_GROUP_CHARS, rateUnits } from "./units";

// Slice 12 Task 19: the units that can hold a rate, in groups.

const textsOf = (units: readonly { text: string }[]) => units.map(({ text }) => text);

describe("rateUnits", () => {
  it("has each unit one time, in a group or in the list that is not sent", () => {
    const { groups, notSent } = rateUnits(shedSections());
    expect(textsOf(notSent)).toEqual(["This scheme insures sheds."]);
    expect([...notSent, ...groups.flat()].map(({ id }) => id).sort()).toEqual(specUnits(shedSections()).units.map(({ id }) => id).sort());
  });

  it("sends a table with no sign of money when its header or its title has a word of a price", () => {
    const table = (title: string, header: string) => specSections(`# A\n\n## ${title}\n\n| Kind | ${header} |\n| --- | --- |\n| Red | 0.85 |\n`);
    expect(rateUnits(table("Kinds", "Rate per mille")).groups).toHaveLength(1);
    expect(rateUnits(table("Premium rates", "Value")).groups).toHaveLength(1);
    expect(rateUnits(table("Kinds", "Height")).groups).toHaveLength(0);
  });

  it("sends a table with two or more amounts in a row, also with no word of a price", () => {
    const table = (row: string) => specSections(`# A\n\n## Drones\n\nThe limit goes down the side and the flights go across.\n\n| Limit | Up to 50 | 51 to 200 |\n| --- | --- | --- |\n${row}\n`);
    expect(rateUnits(table("| £250,000 | £35 | £60 |")).groups).toHaveLength(1);
    expect(rateUnits(table("| £250,000 | £35 | Refer |")).groups).toHaveLength(1);
    // One amount in a row is a limit, and a count is not an amount.
    expect(rateUnits(table("| Standard | £250,000 | 3 days |")).groups).toHaveLength(0);
    expect(rateUnits(table("| Standard | 35 | 60 |")).groups).toHaveLength(0);
  });

  it("does not split a table, and splits a long section at another place", () => {
    const rows = (name: string) => Array.from({ length: 60 }, (_, n) => `| ${name} ${n} | £${n}.50 | ${"x".repeat(40)} |`).join("\n");
    const head = (name: string) => `| ${name} | Rate | Note |\n| --- | --- | --- |\n`;
    const { groups } = rateUnits(specSections(`# A\n\n## Rates\n\nThe first rate table.\n\n${head("One")}${rows("First")}\n\nThe second one.\n\n${head("Two")}${rows("Second")}\n`));
    expect(groups.length).toBeGreaterThan(1);
    for (const name of ["First", "Second"]) expect(groups.filter((units) => units.some(({ text }) => text.startsWith(`| ${name}`)))).toHaveLength(1);
  });

  it("puts short sections in one group, up to the limit", () => {
    const section = (n: number) => `## Fee ${n}\n\nThe fee is £${n}. ${"y".repeat(2500)}\n\n`;
    const { groups } = rateUnits(specSections(`# A\n\n${[1, 2, 3, 4].map(section).join("")}`));
    expect(groups.map((units) => units.length)).toEqual([2, 2]);
    for (const units of groups) expect(textsOf(units).join("").length).toBeLessThanOrEqual(MAX_GROUP_CHARS);
  });
});
