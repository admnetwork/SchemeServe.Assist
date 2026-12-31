import { describe, expect, it } from "vitest";
import { givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, netsOf, review, school } from "../../../../test/rating-school";
import type { GivenItem, GivenMatch } from "./reply";

// The amounts between two bands (slice 12 Part B Task 24). Each text is made up. The hand calculations are in the comments.

const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
type Band = [row: string, from: string | null, to: string | null, value: string];
const table = (bands: Band[], header = "Ticket sales | Rate for each £1,000") => `\n| ${header} |\n| --- | --- |\n${bands.map(([row, , , value]) => `| ${row} | ${value} |`).join("\n")}\n`;
const rates = (bands: Band[]) => school((items, id: UnitId) => items.map((item): GivenItem => (item.label !== "Tickets" ? item : { ...item, factors: [{ question: "TicketSales", fact: "The ticket sales" }], cells: bands.map(([row, from, to, value]) => givenCell(id(`| ${row} `), row, value, [band(from, to)])) })), `- Ticket income: the table gives the rate for each £1,000\n${table(bands)}`);
const at = (...sales: string[]) => sales.map((TicketSales) => caseOf({ SaddlesYN: "No", TicketSales }));
const RATES: Band[] = [["Up to £40,000", null, "40000", "3.00"], ["£40,001 to £90,000", "40001", "90000", "2.00"]];

describe("A gap between two bands", () => {
  it("of £1 between whole pounds closes, and the person sees it", () => {
    const got = rates(RATES);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const found = review(at("40000", "40000.50", "40001"), got);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // The stables are 400. 40 x 3 = 120. 40.0005 x 2 = 80.00. 40.001 x 2 = 80.00.
    expect(netsOf(found)).toEqual(["520.00", "480.00", "480.00"]);
    expect(found.open.filter(({ reason }) => reason.includes("whole pounds")).map(({ reason, does, blocks }) => [reason, does, blocks ?? false])).toEqual([
      ["The specification gives the bands in whole pounds. The rating puts an amount between £40,000 and £40,001 in the band that starts at £40,001.", "Use the next band", false],
    ]);
    expect(found.open.filter(({ reason }) => reason.startsWith("No row gives a rate for 40"))).toEqual([]);
  });

  it("of £1 closes for a loading too", () => {
    const bands: Band[] = [["£1 to £500", "1", "500", "10%"], ["£501 or more", "501", null, "20%"]];
    const got = school((items, id) => [...items, givenItem("Loss", "loading", bands.map(([row, from, to, value]) => givenCell(id(`| ${row} `), row, value.slice(0, -1), [band(from, to)])), { factors: [{ question: "SaddleValue", fact: "The amount" }] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n${table(bands, "Value of the saddles | Loading")}`);
    const found = review([caseOf({ SaddleValue: "500.25", TicketsYN: "No", SaddlesYN: "No" })], got);
    // 400 x 1.20.
    expect(netsOf(found)).toEqual(["480.00"]);
  });

  it.each<[string, Band[], string]>([
    ["more than £1", [RATES[0]!, ["£40,100 to £90,000", "40100", "90000", "2.00"]], "40000.01 to 40099.99"],
    ["less than £1, when the text gives pence", [["Up to £39,999.50", null, "39999.50", "3.00"], ["£40,000 to £90,000", "40000", "90000", "2.00"]], "39999.51 to 39999.99"],
  ])("blocks when it is %s", (_, bands, gap) => {
    const own = review(at("40050"), rates(bands)).open.find(({ reason }) => reason.startsWith(`No row gives a rate for ${gap}`));
    expect(own?.blocks).toBe(true);
  });
});
