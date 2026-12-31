import { describe, expect, it } from "vitest";
import { answers, anyAnswer, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, COVERS, netsOf, rate, review, school, set } from "../../../../test/rating-school";
import { changeBands, changeResult } from "./edits";
import { sliceFormula } from "./slices";
import type { GivenCover, GivenItem, GivenMatch } from "./reply";
import { ratingOf, reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A rate for each slice of a sum, such as "£3.00 on the first £20,000 and £1.00 above that" (slice 12 Part B Task 24). The hand calculations
// are in the comments.

const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const LINE = "- Ticket income: £3.00 for each £1,000 of the first £20,000 of the ticket sales, and £1.00 for each £1,000 above that";
const TABLE = "- Ticket income, for each £1,000 of the ticket sales:\n\n| Kind | First £20,000 | Next £30,000 up to £50,000 | Above £50,000 |\n| --- | --- | --- | --- |\n| Dressage | £3.00 | £1.50 | £0.75 |\n| Jumping | £5.00 | £2.25 | £1.00 |";
const SALES = { question: "TicketSales", fact: "The sales" };
const two = (id: UnitId, bands = [band(null, "20000"), band("20000.01", null)]) =>
  rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", { factors: [SALES], cells: ["3.00", "1.00"].map((value, at) => givenCell(id("- Ticket"), `Slice ${at + 1}`, value, [bands[at]!])) });
const table = (id: UnitId) =>
  givenItem("Tickets", "rate-per-1000", [["Dressage", "3.00", "1.50", "0.75"], ["Jumping", "5.00", "2.25", "1.00"]].flatMap(([kind, ...prices]) => prices.map((price, at) => givenCell(id(`| ${kind}`), `${kind} ${at + 1}`, price, [answers(kind!), [band(null, "20000"), band("20000.01", "50000"), band("50000.01", null)][at]!]))), {
    target: "cover",
    cover: "Tickets",
    factors: [{ question: "Discipline", fact: "The kind" }, SALES],
    alsoFrom: [id("- Ticket")],
  });
const read = (item: (id: UnitId) => GivenItem = two, text = LINE, covers: GivenCover[] = COVERS) => school((items, id) => items.map((one) => (one.label === "Tickets" ? item(id) : one)), text, covers);
const nets = (spec: ReturnType<typeof read>["spec"], ...own: Record<string, string>[]) => netsOf(review(own.map((one) => caseOf({ SaddlesYN: "No", ...one })), { spec }));

describe("A rate for each slice of a sum", () => {
  it("adds the slices, and both calculations agree", () => {
    const { spec, aside, wrong } = read();
    expect([aside, wrong]).toEqual([[], []]);
    // The stables are 400. 10 x 3; 20 x 3; 20 x 3 + 10 x 1; 20 x 3 + 980 x 1; and 470 x 1.10 with the claims.
    expect(nets(spec, { TicketSales: "10000" }, { TicketSales: "20000" }, { TicketSales: "30000" }, { TicketSales: "1000000" }, { TicketSales: "30000", ClaimsYN: "Yes" }, { TicketSales: "" }, { TicketsYN: "No" })).toEqual(["430.00", "460.00", "470.00", "1440.00", "517.00", "400.00", "400.00"]);
    const own = reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect([own.faults, own.notEqual]).toEqual([[], []]);
    expect(own.open.filter(({ label, blocks }) => label === "Tickets" && blocks)).toEqual([]);
  });

  it("charges only a client who takes the cover, also when the rate has the question of that choice", () => {
    const gated = (wanted: GivenMatch) => (id: UnitId) => { const item = two(id); return { ...item, factors: [{ question: "TicketsYN", fact: "The cover" }, ...item.factors], cells: item.cells.map((cell) => ({ ...cell, when: [wanted, ...cell.when] })) }; };
    for (const wanted of [answers("Yes"), anyAnswer]) {
      const { spec, aside } = read(gated(wanted));
      expect(aside).toEqual([]);
      expect(nets(spec, { TicketSales: "30000" }, { TicketSales: "30000", TicketsYN: "No" })).toEqual(["470.00", "400.00"]);
      const { rating } = ratingOf(withTax(spec), set, RATING_SETTINGS, "12");
      const rows = rating.ok ? rating.built.body.tables.flatMap((table) => table.rows) : [];
      const names = rows.filter(({ actions }) => actions.some(({ value }) => value?.includes("TicketSales_Cover]*"))).map(({ conditions }) => conditions.map(({ parameter, value }) => (parameter === "TicketsYN" ? value : parameter)));
      expect(names).toEqual([["Yes", "TicketSales"], ["Yes", "TicketSales"]]);
    }
  });

  it("works with another question, and with three slices", () => {
    const { spec, aside, wrong } = read(table, TABLE);
    expect([aside, wrong]).toEqual([[], []]);
    // Jumping: 20 x 5 + 10 x 2.25; 20 x 5 + 30 x 2.25 + 50 x 1. Dressage: 20 x 3 + 30 x 1.50 + 50 x 0.75
    expect(nets(spec, { TicketSales: "30000" }, { TicketSales: "100000" }, { TicketSales: "100000", Discipline: "Dressage" })).toEqual(["522.50", "617.50", "542.50"]);
    expect(review([], { spec }).notEqual).toEqual([]);
  });

  it("works for the sum of each property", () => {
    const stables = (id: UnitId) => rate("Stables", "rate-per-1000", id("- Ticket"), "3.00", { factors: [{ question: "Yard_StableSI", fact: "The value" }], cells: [givenCell(id("- Ticket"), "First", "3.00", [band(null, "20000")]), givenCell(id("- Ticket"), "Above", "1.00", [band("20000.01", null)])] });
    const { spec } = school((items, id) => [stables(id), ...items.filter(({ basis }) => basis === "minimum" || basis === "fee" || basis === "commission")], LINE.replace("Ticket income", "Ticket stalls").replace("the ticket sales", "the stables"), COVERS.slice(0, 1));
    // 20 x 3 + 180 x 1, and 20 x 3 + 80 x 1 for the second yard.
    const found = review([caseOf(), caseOf({}, [{ Yard_StableSI: "200000", Yard_Alarm: "None" }, { Yard_StableSI: "100000", Yard_Alarm: "None" }])], { spec });
    expect(netsOf(found)).toEqual(["240.00", "380.00"]);
    expect(found.notEqual).toEqual([]);
  });

  it("takes the question of the slices as the sum, when the model names none", () => {
    const { spec, aside } = read(two, LINE, [...COVERS.slice(0, 2), cover("Tickets", null, "TicketsYN")]);
    expect(aside).toEqual([]);
    expect(spec.covers.find(({ name }) => name === "Tickets")).toMatchObject({ sumInsured: "TicketSales" });
    expect(nets(spec, { TicketSales: "30000" })).toEqual(["470.00"]);
  });

  it("does not do so for a band, because one rate is then for the full sum", () => {
    const text = "- Ticket income: £3.00 for each £1,000 when the ticket sales are up to £20,000, and £1.00 for each £1,000 when they are over £20,000";
    const own = read(two, text, [...COVERS.slice(0, 2), cover("Tickets", null, "TicketsYN")]);
    expect(own.aside.map(({ reasons }) => reasons)).toEqual([["No question gives the sum insured of Tickets."]]);
    // With the sum, it is one rate: 30 x 1.00
    expect(nets(read(two, text).spec, { TicketSales: "30000" })).toEqual(["430.00"]);
  });

  it.each([
    ["with a hole between them", [band(null, "20000"), band("30000", null)]],
    ["with no start", [band("5000", "20000"), band("20000.01", null)]],
  ])("asks about slices %s, and cannot build the parts", (_, bands) => {
    const text = `${LINE}. We look at £5,000 and £30,000`;
    const all = withTax(read((id) => two(id, bands), text).spec);
    const id = all.items.find(({ label }) => label === "Tickets")!.id;
    const found = (edits: Parameters<typeof reviewRating>[0]["edits"]) => reviewRating({ read: all, set, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(found([]).open.filter(({ item, blocks, bands: isBands }) => item === id && blocks && isBands)).toHaveLength(1);
    expect(found(changeBands(all, [], id, "slices")).faults.map(({ message }) => message)).not.toEqual([]);
  });

  it("stops when the person takes the rate of a lower slice out", () => {
    const { spec } = read();
    const all = withTax(spec);
    const id = all.items.find(({ label }) => label === "Tickets")!.id;
    const own = reviewRating({ read: all, set, edits: changeResult(all, [], id, 0, { state: "refer" }), settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(own.faults.map(({ message }) => message)).toEqual(["Slice 2 needs a rate for each slice below it."]);
  });

  // The formula has only whole numbers, because SchemeServe reads another number as a binary one.
  it("writes a formula of whole numbers", () => {
    const item = read().spec.items.find(({ label }) => label === "Tickets")!;
    expect([0, 1].map((index) => sliceFormula(item, index, "TicketSales"))).toEqual(["([TicketSales_Cover]*3)/1000", "([TicketSales_Cover]*1+40000)/1000"]);
  });
});
