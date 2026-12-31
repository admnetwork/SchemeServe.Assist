import { describe, expect, it } from "vitest";
import { list, readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, COVERS, cover, netsOf, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { GivenItem, GivenMatch } from "./reply";
import { RATING_SETTINGS } from "./settings";

// A rate on an amount, for a cover with a list of limits that gives a factor (slice 12 Part B Task 24). Each text is made up. The hand
// calculations are in the comments.

const base = schoolSet();
const set: QuestionSet = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, list("RingLimit", "One ring", "Two rings", "Three rings")] } : page)) };
const RATE = "- Tickets: £4.00 for each £1,000 of the first £10,000, and £2.00 for each £1,000 above that";
const FACTORS = "- The rates are for one ring. Multiply the premium by 1.25 when there are two rings, and by 1.60 when there are three";
const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const tickets = (id: UnitId): GivenItem => givenItem("Tickets", "rate-per-1000", [givenCell(id("- Tickets"), "First", "4.00", [band(null, "10000")]), givenCell(id("- Tickets"), "Above", "2.00", [band("10000.01", null)])], { target: "cover", cover: "Tickets", factors: [{ question: "TicketSales", fact: "The ticket sales" }] });
const factors = (id: UnitId, two: string, three: string, unit = "- The rates", other = unit): GivenItem =>
  givenItem("Rings", "loading", [givenCell(id(unit), "One", null, [answers("One ring")], { result: "no-change" }), givenCell(id(unit), "Two", two, [answers("Two rings")]), givenCell(id(other), "Three", three, [answers("Three rings")])], { covers: ["Tickets"], factors: [{ question: "RingLimit", fact: "The rings" }] });
const read = (text: string, two = "1.25", three = "1.60", sum: string | null = "RingLimit", isTable?: string) =>
  readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${RATE}\n${text}\n`, set, (id) => ({ covers: [cover("Tickets", sum, "TicketsYN")], items: [tickets(id), isTable === undefined ? factors(id, two, three) : factors(id, two, three, isTable, "| Three")] }));
const cells = ({ spec }: ReturnType<typeof read>) => spec.items.find(({ label }) => label === "Rings")?.cells.map((cell) => (cell.state === "built" ? `${cell.discount === true ? "-" : "+"}${cell.value}` : cell.state));

const silent = (found: ReturnType<typeof review>) => found.open.filter(({ reason }) => reason.includes("percentages")).map(({ reason, does, blocks }) => [reason, does, blocks]);

describe("A cover with a list of limits as its sum insured", () => {
  it.each(["RingLimit", null])("takes the amount of the slices of its rate, and keeps the factor: %s", (sum) => {
    const got = read(FACTORS, "1.25", "1.60", sum);
    expect([got.wrong, got.aside]).toEqual([[], []]);
    expect(got.spec.covers).toEqual([expect.objectContaining({ name: "Tickets", sumInsured: "TicketSales" })]);
    expect(cells(got)).toEqual(["not-built", "+25", "+60"]);
    const at = (RingLimit: string) => caseOf({ SaddlesYN: "No", TicketSales: "30000", RingLimit });
    const found = review([at("One ring"), at("Two rings"), at("Three rings")], got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 10 x 4 + 20 x 2 = 80. 80 x 1.25 = 100. 80 x 1.60 = 128.
    expect(netsOf(found)).toEqual(["80.00", "100.00", "128.00"]);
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
    ["- The rates are for one ring. Two rings: multiply by 1.35. Three rings: increase by 1.70", "1.35", "1.70", []],
    ["- The rates are for one ring. Two rings: multiply by 1.35 and three rings add 5%", "1.35", "5", []],
  ])("is a percentage only when each number has a word for it: %s", (text, two, three, wanted) => {
    expect(cells(read(text, two, three)) ?? []).toEqual(wanted);
  });

  // Nothing in the text says that the number is a percentage, so 1.35 can be 1.35% or a factor.
  it.each<[string, string | undefined]>([
    ["- The rates are for one ring. The price for two rings is 1.35 of the rate, and for three rings 1.70", undefined],
    ["- The rates are for one ring, and a claim adds 5% to them. The price for two rings is 1.35 of the rate, and for three rings 1.70", undefined],
    ["\nThe rate for one ring is 0.40%.\n\n| Rings | Rate |\n| --- | --- |\n| Two rings | 1.35 |\n| Three rings | 1.70 |\n", "| Two"],
  ])("blocks a loading when the text gives no percentage for it: %s", (text, isTable) => {
    const got = read(text, "1.35", "1.70", "RingLimit", isTable);
    expect([got.wrong, got.aside]).toEqual([[], []]);
    expect(silent(review([], got, undefined, set))).toEqual([["The source text does not say that the numbers are percentages. The rating uses 1.35% and 1.70% of the premium. If they are factors, the price is wrong. Say if this is correct, or change the numbers.", "Use percentages of the premium", true]]);
  });

  it.each<[string, string, string, string?]>([
    ["- The rates are for one ring. Two rings add 12%. Three rings add 35%", "12", "35"],
    ["- The rates are for one ring. Two rings add 12, and three rings add 35 per cent", "12", "35"],
    ["\n| Rings | Loading, % |\n| --- | --- |\n| Two rings | 12 |\n| Three rings | 35 |\n", "12", "35", "| Two"],
    ["\nLoadings in percent:\n\n| Rings | Loading |\n| --- | --- |\n| Two rings | 12 |\n| Three rings | 35 |\n", "12", "35", "| Two"],
    ["- The rates are for one ring. Two rings x 0.80, three rings x 1.25", "0.80", "1.25"],
  ])("asks nothing when the text has the percentage, or a word for a factor: %s", (text, two, three, isTable) => {
    expect(silent(review([], read(text, two, three, "RingLimit", isTable), undefined, set))).toEqual([]);
  });

  it("does not change a percentage", () => {
    expect(cells(read("- The rates are for one ring. Two rings add 12%. Three rings add 35%", "12", "35"))).toEqual(["not-built", "+12", "+35"]);
  });

  it("multiplies also when the loadings of the scheme add", () => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n${RATE}\n${FACTORS}\n- Previous claims: 10% loading\n- Jumping: 20% loading\n`, set, (id) => ({ covers: [cover("Tickets", "RingLimit", "TicketsYN")], items: [
      tickets(id),
      factors(id, "1.25", "1.60"),
      givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Tickets"], factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
      givenItem("Jumping", "loading", [givenCell(id("- Jumping"), "Jumping", "20", [answers("Jumping")]), givenCell(id("- Jumping"), "Dressage", null, [answers("Dressage")], { result: "no-change" })], { covers: ["Tickets"], factors: [{ question: "Discipline", fact: "The kind" }] }),
    ] }));
    const found = review([caseOf({ SaddlesYN: "No", TicketSales: "30000", RingLimit: "Two rings", ClaimsYN: "Yes" })], got, { ...RATING_SETTINGS, loadings: "add" }, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 80 x (1 + 0.10 + 0.20) x 1.25.
    expect(netsOf(found)).toEqual(["130.00"]);
  });
});

describe("A header of a column", () => {
  const under = (header: string) => cells(read(`\n| Rings | ${header} |\n| --- | --- |\n| One ring | 20% |\n| Two rings | 60% |\n| Three rings | 100% |\n`, "60", "100", "RingLimit", "| Two"));

  it.each<[string, string[]]>([
    ["Factor", ["-40", "not-built"]],
    ["Loading factor", ["+60", "+100"]],
    ["Loading", ["+60", "+100"]],
  ])("gives a part of the premium only when it does not name a loading: %s", (header, wanted) => {
    expect(under(header)?.slice(1)).toEqual(wanted);
  });

  const blocks = (header: string, two: string, three: string) => {
    const found = review([], read(`\n| Rings | ${header} |\n| --- | --- |\n| Two rings | ${two} |\n| Three rings | ${three} |\n`, two.replace("%", ""), three.replace("%", ""), "RingLimit", "| Two"), undefined, set);
    return found.open.filter(({ label, reason, blocks: isBlock }) => isBlock && (label === "Rings" || reason.includes("Factor"))).map(({ reason, does }) => [reason, does]);
  };
  it("asks one question with the two results when each percentage is below 100%", () => {
    expect(blocks("Factor", "80%", "95%")).toEqual([['The specification gives 80% and 95% as a factor. The rating adds 80%, so the premium becomes 180% of what it was. As a part of the full premium, it becomes 80%. Say if the rating is correct, or change the numbers.', "Add the percentages to the premium"]]);
  });

  it("asks nothing about the header of a correct table", () => {
    expect(blocks("Factor", "60%", "100%")).toEqual([]);
    expect(blocks("Factor", "1.25", "1.60")).toEqual([]);
  });
});
