import { describe, expect, it } from "vitest";
import { amountLines } from "../../../../test/rating-amounts";
import { question } from "../../../../test/question-set-builder";
import { list, readOf } from "../../../../test/rating-fixed";
import { answers, anyAnswer, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, COVERS, netsOf, rate, school, set as schoolSet } from "../../../../test/rating-school";
import type { Question, QuestionSet } from "../../question-set/types";
import type { GivenCell, GivenItem, GivenMatch } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The inputs of the second review of the new forms (slice 12 Part B Task 24). Each price is by hand: the stables are 400, and there are 4 horses.

const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const withQuestions = (...own: Question[]): QuestionSet => ({ ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) });
type Got = ReturnType<typeof school>;
const review = ({ spec }: Got, set: QuestionSet, cases: Record<string, string>[] = []) =>
  reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: cases.map((own, index) => ({ id: String(index), label: "", priced: caseOf({ SaddlesYN: "No", ...own }) })), rules: { levels: [7] } });
const blocksOf = (found: ReturnType<typeof review>, label: string) => found.open.filter((one) => one.label === label && one.blocks).map(({ reason }) => reason);
const asideOf = ({ aside }: Got) => aside.map(({ given }) => given.label);

const HEAD = "# Riding School Scheme\n\n## 1. Rates\n\n- Stables: £2.00 for each £1,000\n\n";
const FOOT = "\n\n## 3. Premiums\n\n- A policy has a fee of £30\n- Commission is 20% of the premium\n";
const plainItems = (id: UnitId): GivenItem[] => [
  rate("Stables", "rate-per-1000", id("- Stables"), "2.00"),
  givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
  givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
];

describe("A line above that names the thing", () => {
  const read = (text: string, starts: [string, string], high = "High") => {
    const set = withQuestions(list("VetLimit", "Low", high));
    const got = readOf(`${HEAD}## 2. Vets\n\n${text}${FOOT}`, set, (id) => ({
      covers: [COVERS[0]!, cover("Vets", null, "TicketsYN")],
      items: [...plainItems(id), givenItem("Vets", "flat-premium", [givenCell(id(starts[0]), "Low", "15", [answers("Low"), anyAnswer]), givenCell(id(starts[1]), high, "40", [answers(high), anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "VetLimit", fact: "The limit" }, { question: "Horses", fact: "The number of horses" }] })],
    }));
    return { got, found: review(got, set, [{ VetLimit: "Low" }, { VetLimit: high }]) };
  };
  const LINE = "The vets have this premium for each horse:\n\n";
  const LIST: [string, string] = ["- Low", "- High"];
  const ROWS: [string, string] = ["| Low", "| High"];

  it.each([
    ["the words before the amount", `${LINE}- Low limit: £15\n- High limit, for the policy: £40`, LIST],
    ["one premium", `${LINE}- Low limit: £15\n- High limit, one premium for the whole policy: £40`, LIST],
    ["the name of a row", `${LINE}| Vet limit | Premium |\n| --- | --- |\n| Low | £15 |\n| High (whole policy) | £40 |`, ROWS],
    ["the note of a row", `${LINE}| Vet limit | Premium | Note |\n| --- | --- | --- |\n| Low | £15 | |\n| High | £40 | One premium for the policy |`, ROWS],
    ["a nearer line", `${LINE}- Low limit: £15\n\nPremium for the policy:\n\n- High limit: £40`, LIST],
    ["the word flat", `${LINE}- Low limit: £15\n- High limit, flat price: £40`, LIST],
    ["the word fixed", `${LINE}- Low limit: £15\n- High limit (fixed): £40`, LIST],
    ["any number", `${LINE}- Low limit: £15\n- High limit, any number of horses: £40`, LIST],
    ["the words after the amount", `${LINE}- Low limit: £15\n- High limit: £40 for the policy`, LIST],
  ])("does not name it when %s speaks of the policy", (_, text, starts) => {
    expect(asideOf(read(text, starts).got)).toEqual(["Vets"]);
  });

  it("does not name it for a row about the whole of something", () => {
    expect(asideOf(read(`${LINE}- Low limit: £15\n- Whole yard: £40`, ["- Low", "- Whole"], "Whole yard").got)).toEqual(["Vets"]);
  });

  it("asks when a later sentence speaks of the policy", () => {
    const { got, found } = read(`${LINE}- Low limit: £15\n- High limit: £40\n\nThe premium of the high limit is for the policy.`, LIST);
    expect(asideOf(got).length === 1 || amountLines(found).some((line) => line.includes("The premium of the high limit is for the policy"))).toBe(true);
  });

  it.each([
    ["a line", `${LINE}- Low limit: £15\n- High limit: £40`, LIST],
    ["the header of the column", "| Vet limit | Premium for each horse |\n| --- | --- |\n| Low | £15 |\n| High | £40 |", ROWS],
  ])("names it for a clear list with %s", (_, text, starts) => {
    const { got, found } = read(text, starts);
    expect([asideOf(got), found.faults, found.notEqual, blocksOf(found, "Vets")]).toEqual([[], [], [], []]);
    // 4 x 15, and 4 x 40
    expect(netsOf(found)).toEqual(["460.00", "560.00"]);
  });

  it("does not use the header of another column", () => {
    const { got, found } = read("| Vet limit | Premium | Excess for each horse |\n| --- | --- | --- |\n| Low | £15 | £100 |\n| High | £40 | £200 |", ROWS);
    expect(asideOf(got).length === 1 || netsOf(found).join() === "415.00,440.00").toBe(true);
  });
});

const SALES = { question: "TicketSales", fact: "The sales" };
const tickets = (values: [string, string] = ["3.00", "1.00"], more: Partial<GivenItem> = {}) => (id: UnitId) =>
  rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", { factors: [SALES], cells: values.map((value, at): GivenCell => givenCell(id("- Ticket"), `Slice ${at + 1}`, value, [at === 0 ? band(null, "20000") : band("20000.01", null)])), ...more });
const readTickets = (text: string, item: (id: UnitId) => GivenItem = tickets()) => school((items, id) => items.map((one) => (one.label === "Tickets" ? item(id) : one)), `- Ticket income: ${text}`);

describe("The unit of each band", () => {
  it.each([
    "£60 for the first £20,000, and £1.00 for each £1,000 above that",
    "£60 for the first £20,000, then £1.00 for each £1,000 above that",
    "£60 up to £20,000, plus £1.00 for each £1,000 above £20,000",
  ])("does not read a fixed amount as a rate: %s", (text) => {
    const got = readTickets(text, tickets(["60", "1.00"]));
    expect(asideOf(got)).toEqual(["Tickets"]);
    expect(got.spec.notBuilt?.find(({ label }) => label === "Tickets")?.source).toContain("£60");
    expect(review(got, schoolSet).open.filter(({ bands }) => bands)).toEqual([]);
  });
});

describe("A slice in the middle with no unit", () => {
  const three = (value: string) => (id: UnitId) => rate("Tickets", "rate-per-1000", "", "3.00", { factors: [SALES], cells: ([["3.00", null, "20000"], [value, "20000.01", "50000"], ["1.00", "50000.01", null]] as const).map(([own, from, to], at) => givenCell(id("- Ticket"), `Slice ${at + 1}`, own, [band(from, to)])) });
  const line = (middle: string, last = "£1.00 for each £1,000 above that") => `£3.00 for each £1,000 of the first £20,000, ${middle}, and ${last}`;

  it("has the unit of the first and the last one", () => {
    const got = readTickets(line("£2.00 for the next £30,000"), three("2.00"));
    const found = review(got, schoolSet, [{ TicketSales: "60000" }]);
    expect([got.aside, got.wrong, found.notEqual, found.open.filter(({ bands }) => bands)]).toEqual([[], [], [], []]);
    // 400 + 20 x 3 + 30 x 2 + 10 x 1
    expect(netsOf(found)).toEqual(["530.00"]);
  });

  it.each([["a fixed £2.00 for the next £30,000", "2.00"], ["£2.00 flat for the next £30,000", "2.00"], ["£2.00 for the next £30,000 for each stable", "2.00"], ["£60 for the next £30,000", "60"]])("stays aside for: %s", (middle, value) => {
    expect(asideOf(readTickets(line(middle), three(value)))).toEqual(["Tickets"]);
  });

  it("stays aside when the two units are different", () => {
    expect(asideOf(readTickets(line("£2.00 for the next £30,000", "£1.00 for each £100 above that"), three("2.00")))).toEqual(["Tickets"]);
  });
});

describe("Slices of a sum of each property", () => {
  const two = [{ Yard_StableSI: "20000", Yard_Alarm: "None" }, { Yard_StableSI: "20000", Yard_Alarm: "None" }];
  const read = (text: string) => school((items, id) => [{ ...tickets()(id), label: "Stables", cover: "Stables", factors: [{ question: "Yard_StableSI", fact: "The value" }] }, ...items.filter(({ basis }) => basis === "fee" || basis === "commission")], `- Ticket income: ${text}`, COVERS.slice(0, 1));

  it.each(["of the total sum insured", "of the total value of all stables", "of the value of the stables together"])("stay aside when the text says %s", (end) => {
    expect(asideOf(read(`£3.00 for each £1,000 of the first £20,000 ${end}, and £1.00 for each £1,000 above that`))).toEqual(["Stables"]);
  });

  const cases = [{ id: "a", label: "", priced: caseOf({}, two) }];
  const under = (title: string, line: string, words: [string, string]) =>
    readOf(`# Riding School Scheme\n\n## 1. ${title}\n\n${line}\n\n- ${words[0]} £20,000: £3.00\n- ${words[1]}: £1.00${FOOT}`, schoolSet, (id) => ({
      covers: COVERS.slice(0, 1),
      items: [...plainItems((start) => (start === "- Stables" ? "" : id(start))).slice(1), rate("Stables", "rate-per-1000", "", "3.00", { factors: [{ question: "Yard_StableSI", fact: "The value" }], cells: [givenCell(id(`- ${words[0]}`), "Low", "3.00", [band(null, "20000")]), givenCell(id(`- ${words[1]}`), "High", "1.00", [band("20000.01", null)])] })],
    }));

  // The right price is 80.00, and the sum of each property gives 120.00 or 80.00 only by accident.
  it.each<[string, string, [string, string]]>([
    ["Rates", "Stables, rates for each £1,000 of the total sum insured:", ["First", "Above that"]],
    ["Rates", "Stables, rates for each £1,000 of the total sum insured:", ["Up to", "Above £20,000"]],
    ["Rates", "Stables: add the values of the properties together and use these rates for each £1,000.", ["First", "Above that"]],
    ["Rates on the total value", "Stables, rates for each £1,000:", ["First", "Above that"]],
    ["Rates", "Stables, rates for each £1,000 of the aggregate value:", ["First", "Above that"]],
  ])("stay aside when a title or a line above says it: %s, %s %s", (title, line, words) => {
    expect(asideOf(under(title, line, words))).toEqual(["Stables"]);
  });

  it("are for each property when the line above says nothing of a total", () => {
    const got = under("Rates for all covers", "Stables, rates for each £1,000 of the sum insured:", ["First", "Above that"]);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    // 2 x 20 x 3
    expect(netsOf(reviewRating({ read: withTax(got.spec), set: schoolSet, edits: [], settings: RATING_SETTINGS, cases, rules: { levels: [7] } }))).toEqual(["120.00"]);
  });

  it("are for each property with no such word", () => {
    const { spec } = read("£3.00 for each £1,000 of the first £20,000 of the sum insured, and £1.00 for each £1,000 above that");
    const found = reviewRating({ read: withTax(spec), set: schoolSet, edits: [], settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({}, two) }], rules: { levels: [7] } });
    // 2 x 20 x 3
    expect(netsOf(found)).toEqual(["120.00"]);
  });
});

describe("The word add beside a word for a discount", () => {
  const read = (text: string, isDiscount: boolean) => school((items) => items.map((one) => (one.label === "Previous claims" ? { ...one, cells: one.cells.map((cell) => (cell.label === "Claims" ? { ...cell, value: "20", isDiscount } : cell)) } : one)), undefined, COVERS, schoolSet, (all) => all.replace("- Previous claims: 10% loading", `- Previous claims: ${text}`));

  it.each(["add 20% to the discounted premium", "add 20% with no discount", "add 20% and remove the no claims discount", "add 20% if the discount is lost", "20% on the discounted premium", "add 20% to the premium after discounts"])("asks for: %s", (text) => {
    for (const isDiscount of [false, true]) {
      const got = read(text, isDiscount);
      expect(got.wrong).toEqual([]);
      expect(blocksOf(review(got, schoolSet), "Claims")).toEqual(["The text does not say if 20 for Claims makes the premium higher or lower."]);
    }
  });

  it.each(["add 20% discount", "add 20% off", "add a 20% discount"])("is a discount for: %s", (text) => {
    expect(read(text, false).wrong).toHaveLength(1);
    // 400 x 0.80
    expect(netsOf(review(read(text, true), schoolSet, [{ ClaimsYN: "Yes", TicketsYN: "No" }]))).toEqual(["320.00"]);
  });
});

describe("One band of a loading with an upper end", () => {
  const set = withQuestions({ ...question("ClaimsCount", "Number"), text: "Number of claims" });
  const above = (text: string, from: string | null) => {
    const got = school((items, id) => [...items, givenItem("Claims", "loading", [givenCell(id("- Number"), "Band", "10", [band(from, "3")])], { factors: [{ question: "ClaimsCount", fact: "The number of claims" }] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Number of claims: ${text}`, COVERS, set);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    return got.spec.items.find(({ label }) => label === "Claims")!.cells.slice(1).map(({ label, state }) => [label, state]);
  };

  it.each([["up to three claims, add 10%", null], ["1 to 3 claims, add 10%", "1"], ["a maximum of three claims, add 10%", null], ["no more than three claims, add 10%", null]])("refers a higher number for: %s", (text, from) => {
    expect(above(text, from)).toEqual([["4 or more", "refer"]]);
  });

  it.each(["less than four claims, add 10%", "under four claims, add 10%"])("refers a higher number of claims for: %s", (text) => {
    expect(above(text, null)).toEqual([["4 or more", "refer"]]);
  });

  it.each([["Number of losses in the last five years", 1], ["In the last five years, how many accidents?", 1], ["Convictions", 1], ["Years since the last claim", 0], ["Years of experience", 0], ["Age of the youngest rider", 0]] as const)("looks at what the number counts: %s", (text, right) => {
    const own = withQuestions({ ...question("Count", "Number"), text });
    const got = school((items, id) => [...items, givenItem("Count", "loading", [givenCell(id("- The count"), "Band", "10", [band(null, "3")])], { factors: [{ question: "Count", fact: "The count" }] })], "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- The count: less than four of these add 10%", COVERS, own);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    expect(got.spec.items.find(({ label }) => label === "Count")!.cells.filter(({ state }) => state === "refer")).toHaveLength(right);
  });
});

describe("Two lists of slices", () => {
  const lines = (first: string, second: string) => `- Tickets for dressage: £3.00 for each £1,000 of the first ${first}, and £1.00 for each £1,000 above that\n- Tickets for jumping: £5.00 for each £1,000 of the first ${second}, and £2.00 for each £1,000 above that`;
  const item = (end: number) => (id: UnitId) =>
    rate("Tickets", "rate-per-1000", "", "3.00", { factors: [{ question: "Discipline", fact: "The kind" }, SALES], cells: ([["Dressage", null, "20000", "3.00"], ["Dressage", "20000.01", null, "1.00"], ["Jumping", null, String(end), "5.00"], ["Jumping", `${end}.01`, null, "2.00"]] as const).map(([kind, from, to, value]) => givenCell(id(`- Tickets for ${kind.toLowerCase()}`), `${kind} ${from ?? 0}`, value, [answers(kind), band(from, to)])) });

  it.each([[10000, "£10,000", ["470.00", "490.00"]], [20000, "£20,000", ["470.00", "520.00"]]] as const)("keep their own ends: %s", (end, text, right) => {
    const got = school((items, id) => items.map((one) => (one.label === "Tickets" ? item(end)(id) : one)), lines("£20,000", text));
    const found = review(got, schoolSet, [{ TicketSales: "30000", Discipline: "Dressage" }, { TicketSales: "30000", Discipline: "Jumping" }]);
    expect([got.aside, got.wrong, found.faults, found.notEqual]).toEqual([[], [], [], []]);
    expect(netsOf(found)).toEqual(right);
  });
});

describe("Other clear words for the bands", () => {
  const priced = (text: string) => {
    const got = readTickets(text);
    const found = review(got, schoolSet, [{ TicketSales: "30000" }]);
    return [got.aside, got.wrong, found.faults, found.notEqual, found.open.filter(({ bands }) => bands).length, netsOf(found)];
  };

  it.each([
    ["£3.00 for each £1,000 up to £20,000 plus £1.00 for each additional £1,000 over £20,000", "470.00"],
    ["£3.00 for each £1,000 up to £20,000 and £1.00 for each £1,000 of the amount above £20,000", "470.00"],
    ["sales up to £20,000 have a rate of £3.00 for each £1,000 of the full sales, and sales above £20,000 have a rate of £1.00 for each £1,000 of the full sales", "430.00"],
  ])("ask nothing for: %s", (text, right) => {
    expect(priced(text)).toEqual([[], [], [], [], 0, [right]]);
  });

  // The full sum gives 430, and the parts give 470.
  it.each([
    "£3.00 for each £1,000 of the total sales up to £20,000, and £1.00 for each £1,000 of the total sales over £20,000",
    "£3.00 for each £1,000 of all sales up to £20,000, and £1.00 for each £1,000 of all sales above £20,000",
    "£3.00 for each £1,000 of the total sales to £20,000, and £1.00 for each £1,000 of the total sales which exceed £20,000",
    "£3.00 for each £1,000 of the total sales, up to £20,000, and £1.00 for each £1,000 of the total sales, above £20,000",
  ])("ask when a limit comes after the full sum: %s", (text) => {
    expect(priced(text)[4]).toBe(1);
  });

  it.each(["of the total sales", "of all of the sales"])("ask when only the last band is %s", (end) => {
    expect(priced(`£3.00 for each £1,000 of the first £20,000. Above £20,000, £1.00 for each £1,000 ${end}`)[4]).toBe(1);
  });
});
