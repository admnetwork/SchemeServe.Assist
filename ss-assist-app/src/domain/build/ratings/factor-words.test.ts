import { describe, expect, it } from "vitest";
import { list, readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, COVERS, cover, netsOf, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { GivenItem, GivenMatch } from "./reply";

// A rate on an amount, for a cover with a list of limits that gives a factor (slice 12 Part B Task 24). Each text is made up. The hand
// calculations are in the comments.

const base = schoolSet();
const set: QuestionSet = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, list("RingLimit", "One ring", "Two rings", "Three rings")] } : page)) };
const RATE = "- Tickets: £3.00 for each £1,000 of the first £20,000, and £1.00 for each £1,000 above that";
const FACTORS = "- The rates are for one ring. For two rings multiply the answer by 1.15, and for three rings by 1.40";
const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const tickets = (id: UnitId): GivenItem => givenItem("Tickets", "rate-per-1000", [givenCell(id("- Tickets"), "First", "3.00", [band(null, "20000")]), givenCell(id("- Tickets"), "Above", "1.00", [band("20000.01", null)])], { target: "cover", cover: "Tickets", factors: [{ question: "TicketSales", fact: "The ticket sales" }] });
const factors = (id: UnitId, two: string, three: string, unit = "- The rates"): GivenItem =>
  givenItem("Rings", "loading", [givenCell(id(unit), "One", null, [answers("One ring")], { result: "no-change" }), givenCell(id(unit), "Two", two, [answers("Two rings")]), givenCell(id(unit), "Three", three, [answers("Three rings")])], { covers: ["Tickets"], factors: [{ question: "RingLimit", fact: "The rings" }] });
const read = (text: string, two = "1.15", three = "1.40", sum: string | null = "RingLimit") =>
  readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${RATE}\n${text}\n`, set, (id) => ({ covers: [cover("Tickets", sum, "TicketsYN")], items: [tickets(id), factors(id, two, three)] }));
const cells = ({ spec }: ReturnType<typeof read>) => spec.items.find(({ label }) => label === "Rings")?.cells.map((cell) => (cell.state === "built" ? `${cell.discount === true ? "-" : "+"}${cell.value}` : cell.state));

describe("A cover with a list of limits as its sum insured", () => {
  it.each(["RingLimit", null])("takes the amount of the slices of its rate, and keeps the factor: %s", (sum) => {
    const got = read(FACTORS, "1.15", "1.40", sum);
    expect([got.wrong, got.aside]).toEqual([[], []]);
    expect(got.spec.covers).toEqual([expect.objectContaining({ name: "Tickets", sumInsured: "TicketSales" })]);
    expect(cells(got)).toEqual(["not-built", "+15", "+40"]);
    const at = (RingLimit: string) => caseOf({ SaddlesYN: "No", TicketSales: "30000", RingLimit });
    const found = review([at("One ring"), at("Two rings"), at("Three rings")], got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 20 x 3 + 10 x 1 = 70. 70 x 1.15 = 80.50. 70 x 1.40 = 98.
    expect(netsOf(found)).toEqual(["70.00", "80.50", "98.00"]);
  });

  it("still has a fault when the rate names no other amount", () => {
    const got = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Saddles: 0.50% of the value\n", set, (id) => ({ covers: [{ ...COVERS[1]!, sumInsured: "RingLimit" }], items: [givenItem("Saddles", "percent-of-sum-insured", [givenCell(id("- Saddles"), "Saddles", "0.50")], { target: "cover", cover: "Saddles" })] }));
    expect(got.wrong.flatMap(({ faults }) => faults)).toEqual(["Saddles: RingLimit is not a money question."]);
  });
});

describe("A factor of the premium", () => {
  it.each<[string, string, string, string[]]>([
    ["- The rates are for one ring. Two rings x 0.80, three rings x 1.25", "0.80", "1.25", ["not-built", "-20", "+25"]],
    ["- The rates are for one ring. Two rings: 1.1 times the premium. Three rings: multiplied by 1.2", "1.1", "1.2", []],
    ["- The rates are for one ring. Two rings: multiply by 1.15. Three rings: increase by 1.40", "1.15", "1.40", []],
    ["- The rates are for one ring. Two rings: multiply by 1.15 and three rings add 5%", "1.15", "5", []],
  ])("is a percentage only when each number has a word for it: %s", (text, two, three, wanted) => {
    expect(cells(read(text, two, three)) ?? []).toEqual(wanted);
  });

  it("does not change a percentage", () => {
    expect(cells(read("- The rates are for one ring. Two rings add 15%. Three rings add 40%", "15", "40"))).toEqual(["not-built", "+15", "+40"]);
  });
});
