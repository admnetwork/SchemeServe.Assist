import { describe, expect, it } from "vitest";
import { readOf, list, yesNo } from "../../../../test/rating-fixed";
import { column, question } from "../../../../test/question-set-builder";
import { answers, givenCell, givenItem, unitIdIn, unitsIn, type UnitId } from "../../../../test/rating-read";
import { newSchemeSet } from "../new-scheme-set";
import { specSections } from "../spec-sections";
import type { QuestionSet } from "../../question-set/types";
import type { PriceCase } from "./case";
import { changeResult } from "./edits";
import { ratingSpecOf, recordRead, startRead } from "./read";
import type { GivenCover, GivenItem } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// A cover whose sum insured is one question of the policy, and not a column of the properties (slice 12 Part B Task 24). A made-up scheme
// for riding schools. The hand calculations are in the comments.

const TEXT = (tickets = "- Ticket income: £3.00 for each £1,000 of the ticket sales") =>
  `# Riding School Scheme\n\n## 1. Rates\n\n- The stables: £2.00 for each £1,000 of the value\n- Saddles: 0.50% of the value of the saddles\n${tickets}\n\n## 2. Premiums\n\n- Previous claims: 10% loading\n- A fitted alarm: 5% discount\n- The smallest premium of a policy is £100\n- A policy has a fee of £30\n- Commission is 20% of the premium\n`;

function schoolSet(): QuestionSet {
  const set = newSchemeSet();
  const [first, ...rest] = set.questionPages;
  const yards = question("Yard", "MultiPage", [{ ...column("StableSI", "Money"), text: "Stables" }, { ...column("Alarm", "DropDown"), text: "Alarm", options: ["None", "Fitted"].map((value) => ({ key: value, value })) }]);
  const own = [yesNo("SaddlesYN"), question("SaddleValue", "Money"), yesNo("TicketsYN"), question("TicketSales", "Money"), yesNo("ClaimsYN", "Previous claims"), list("Discipline", "Dressage", "Jumping"), question("Horses", "Number")];
  return { ...set, questionPages: [{ ...first!, questions: [{ ...yards, charges: [], modifiers: [] }, ...own] }, ...rest] };
}
const set = schoolSet();

const cover = (name: string, sumInsured: string | null, by: string | null): GivenCover => ({ name, sumInsured, chosenBy: by === null ? null : { question: by, answer: "Yes" } });
const COVERS = [cover("Stables", "Yard_StableSI", null), cover("Saddles", "SaddleValue", "SaddlesYN"), cover("Tickets", "TicketSales", "TicketsYN")];
const rate = (name: string, basis: GivenItem["basis"], unit: string, value: string, more: Partial<GivenItem> = {}) => givenItem(name, basis, [givenCell(unit, name, value)], { target: "cover", cover: name, ...more });
const saddles = (id: UnitId) => rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50");
const itemsOf = (id: UnitId): GivenItem[] => [
  rate("Stables", "rate-per-1000", id("- The stables"), "2.00"),
  saddles(id),
  rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00"),
  givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
  givenItem("Alarm", "loading", [givenCell(id("- A fitted"), "Fitted", "5", [answers("Fitted")], { isDiscount: true }), givenCell(id("- A fitted"), "None", null, [answers("None")], { result: "no-change" })], { factors: [{ question: "Yard_Alarm", fact: "The alarm" }] }),
  givenItem("Smallest premium", "minimum", [givenCell(id("- The smallest"), "Smallest premium", "100")]),
  givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
  givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
];
const school = (change: (items: GivenItem[], id: UnitId) => GivenItem[] = (items) => items, tickets?: string, covers = COVERS) => readOf(TEXT(tickets), set, (id) => ({ covers, items: change(itemsOf(id), id) }));

const caseOf = (own: Record<string, string> = {}, yards = [{ Yard_StableSI: "200000", Yard_Alarm: "None" }]): PriceCase => ({
  answers: { SaddlesYN: "Yes", SaddleValue: "8000", TicketsYN: "Yes", TicketSales: "30000", ClaimsYN: "No", Discipline: "Jumping", Horses: "4", ...own },
  properties: yards,
});
function review(cases: PriceCase[], { spec } = school(), settings: RatingSettings = RATING_SETTINGS) {
  const read = withTax(spec);
  return reviewRating({ read, set, edits: changeResult(read, [], "ipt", 0, { state: "built", value: "12" }), settings, cases: cases.map((priced, index) => ({ id: `case-${index}`, label: "", priced })), rules: { levels: [7] } });
}
const netsOf = (found: ReturnType<typeof review>) => found.examples.map(({ now }) => ("amounts" in now ? now.amounts.net : now.text));

describe("A sum insured of the policy", () => {
  it("prices the cover one time for the policy, and both calculations agree", () => {
    const found = review([
      // 200 x 2.00 + 8,000 x 0.50% + 30 x 3.00 = 400 + 40 + 90
      caseOf(),
      // Two yards: 400 + 200, and the saddles and the tickets one time.
      caseOf({}, [{ Yard_StableSI: "200000", Yard_Alarm: "None" }, { Yard_StableSI: "100000", Yard_Alarm: "None" }]),
      // No saddles: an old value of a hidden question gives no premium.
      caseOf({ SaddlesYN: "No" }),
      // 530 x 1.10
      caseOf({ ClaimsYN: "Yes" }),
      // The alarm is an answer of each yard, so it changes the stables only: 400 x 0.95 + 130
      caseOf({}, [{ Yard_StableSI: "200000", Yard_Alarm: "Fitted" }]),
      // No value for the saddles: 400 + 90
      caseOf({ SaddleValue: "" }),
    ]);
    expect(found.faults).toEqual([]);
    expect(found.rating.ok).toBe(true);
    expect(netsOf(found)).toEqual(["530.00", "730.00", "490.00", "583.00", "510.00", "490.00"]);
    expect(found.notEqual).toEqual([]);
  });

  it("gives the same prices when the loadings add", () => {
    // 530 x 1.10. The alarm with the claims: 400 x 1.05 + 130 x 1.10
    const found = review([caseOf({ ClaimsYN: "Yes" }), caseOf({ ClaimsYN: "Yes" }, [{ Yard_StableSI: "200000", Yard_Alarm: "Fitted" }])], school(), { ...RATING_SETTINGS, loadings: "add" });
    expect(netsOf(found)).toEqual(["583.00", "563.00"]);
    expect(found.notEqual).toEqual([]);
  });

  it("asks about a loading that depends on each property, because it cannot change the cover", () => {
    const asked = review([]).open.filter(({ label }) => label === "Alarm").map(({ reason }) => reason);
    expect(asked).toContainEqual("Alarm depends on an answer of each property, so it cannot change the premium of Saddles and Tickets, which is for the policy.");
  });

  it("gives back a rate with a factor of each property", () => {
    const { wrong } = school((items, id) => items.map((item) => (item.label === "Saddles" ? { ...saddles(id), factors: [{ question: "Yard_Alarm", fact: "The alarm" }], cells: [givenCell(id("- Saddles"), "Saddles", "0.50", [answers("None", "Fitted")])] } : item)));
    expect(wrong.map(({ faults }) => faults)).toEqual([["Yard_Alarm is a question of each property, and the sum insured of Saddles is for the policy."]]);
  });

  it("gives back a sum insured that is not an amount of money", () => {
    const { wrong } = school(undefined, undefined, COVERS.map((one) => (one.name === "Saddles" ? { ...one, sumInsured: "Horses" } : one)));
    expect(wrong.map(({ faults }) => faults)).toEqual([["Saddles: Horses is not a money question."]]);
  });

  // 30,000 of sales: 20 x 3.00 + 10 x 1.00 = 70, and one rate on the full sum gives 30.
  it("does not price a rate for each slice of the sum as one rate on the full sum", () => {
    const text = "- Ticket income: £3.00 for each £1,000 of the first £20,000 of the ticket sales, and £1.00 for each £1,000 above that";
    const bands = (id: UnitId) =>
      rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", {
        factors: [{ question: "TicketSales", fact: "The sales" }],
        cells: [givenCell(id("- Ticket"), "First", "3.00", [{ answers: null, from: null, to: "20000" }]), givenCell(id("- Ticket"), "Above", "1.00", [{ answers: null, from: "20000.01", to: null }])],
      });
    const { spec, aside } = school((items, id) => items.map((item) => (item.label === "Tickets" ? bands(id) : item)), text);
    expect(aside.map(({ reasons }) => reasons)).toEqual([["Each rate is for one slice of the sum insured, and Assist can build one rate for the full sum only."]]);
    expect(spec.covers.map(({ name }) => name)).toEqual(["Stables", "Saddles"]);
  });
});

describe("The second reply of a group", () => {
  it("keeps the sum insured of a good item when the second reply gives none", () => {
    const start = startRead(specSections(TEXT()));
    const id = unitIdIn(unitsIn(start));
    const [group] = start.groups;
    // The first reply has no item for the tickets, so there is a second call.
    const first = recordRead(start, group!.id, { reply: { covers: COVERS, items: itemsOf(id).filter(({ label }) => label !== "Tickets"), noRate: [] } }, set);
    const second = recordRead(first, group!.id, { reply: { covers: [cover("Saddles", null, "SaddlesYN"), COVERS[2]!], items: [itemsOf(id)[2]!], noRate: [] } }, set);
    const { spec, aside } = ratingSpecOf(second, set);
    expect(aside).toEqual([]);
    expect(spec.covers.find(({ name }) => name === "Saddles")).toEqual({ name: "Saddles", sumInsured: "SaddleValue", selectedBy: { question: "SaddlesYN", answer: "Yes" } });
  });
});

// The limit goes down the side of the table, and the ticket sales go across.
describe("A grid of fixed prices with its bands in the header", () => {
  const GRID = "# Riding School Scheme\n\n## 1. Refunds\n\n| Limit | Sales up to £40,000 | Sales £40,001 to £90,000 |\n| --- | --- | --- |\n| Low | £15 | £25 |\n| High | £35 | £65 |\n";
  const gridSet: QuestionSet = { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, list("RefundLimit", "Low", "High")] } : page)) };
  const BANDS = [{ answers: null, from: null, to: "40000" }, { answers: null, from: "40001", to: "90000" }];
  const grid = (bands = BANDS) =>
    readOf(GRID, gridSet, (id) => ({
      covers: [cover("Refunds", null, "SaddlesYN")],
      items: [
        givenItem("Refunds", "flat-premium", ([["Low", "15", "25"], ["High", "35", "65"]] as const).flatMap(([limit, ...prices]) => prices.map((price, at) => givenCell(id(`| ${limit}`), `${limit} ${at}`, price, [answers(limit), bands[at]!]))), {
          target: "cover",
          cover: "Refunds",
          factors: [{ question: "RefundLimit", fact: "The limit" }, { question: "TicketSales", fact: "The sales" }],
        }),
      ],
    }));

  it("prices each cell of the grid", () => {
    const { spec, wrong } = grid();
    expect(wrong).toEqual([]);
    const read = withTax(spec);
    const priced = (RefundLimit: string, TicketSales: string) => ({ id: RefundLimit + TicketSales, label: "", priced: caseOf({ RefundLimit, TicketSales }) });
    const found = reviewRating({ read, set: gridSet, edits: changeResult(read, [], "ipt", 0, { state: "built", value: "12" }), settings: RATING_SETTINGS, cases: [priced("Low", "40000"), priced("Low", "40001"), priced("High", "1000"), priced("High", "90000")], rules: { levels: [7] } });
    expect(netsOf(found)).toEqual(["15.00", "25.00", "35.00", "65.00"]);
    expect(found.notEqual).toEqual([]);
  });

  it("gives back a price with the band of another column", () => {
    const { wrong } = grid([BANDS[1]!, BANDS[0]!]);
    expect(wrong.flatMap(({ faults }) => faults)).toContain("The source text does not give 90000.");
  });
});
