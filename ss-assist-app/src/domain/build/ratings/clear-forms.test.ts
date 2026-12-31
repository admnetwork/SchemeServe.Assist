import { describe, expect, it } from "vitest";
import { amountLines } from "../../../../test/rating-amounts";
import { question } from "../../../../test/question-set-builder";
import { list, yesNo } from "../../../../test/rating-fixed";
import { anyAnswer, answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, COVERS, netsOf, rate, school, set as schoolSet } from "../../../../test/rating-school";
import type { Question, QuestionSet } from "../../question-set/types";
import { changeBands } from "./edits";
import type { RatingItem } from "./items";
import type { GivenCell, GivenItem, GivenMatch } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The inputs of the independent review of the new forms (slice 12 Part B Task 24). Each text gives a wrong price when the code is too sure.
// Each price is by hand: the stables are 400.

const band = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });
const withQuestions = (...own: Question[]): QuestionSet => ({ ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) });
type Got = ReturnType<typeof school>;
type Own = Record<string, string>;
const review = ({ spec }: Got, set: QuestionSet, cases: Own[] = [], edits: Parameters<typeof reviewRating>[0]["edits"] = []) =>
  reviewRating({ read: withTax(spec), set, edits, settings: RATING_SETTINGS, cases: cases.map((own, index) => ({ id: String(index), label: "", priced: caseOf({ SaddlesYN: "No", ...own }) })), rules: { levels: [7] } });
const blocksOf = (found: ReturnType<typeof review>, label: string) => found.open.filter((one) => one.label === label && one.blocks).map(({ reason }) => reason);

describe("A price for each thing", () => {
  const set = withQuestions(list("VetLimit", "Low", "High"));
  const vets = (low: string, high = low) => (id: UnitId) =>
    givenItem("Vets", "flat-premium", [givenCell(id(low), "Low", "12.50", [answers("Low"), anyAnswer]), givenCell(id(high), "High", "40", [answers("High"), anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "VetLimit", fact: "The limit" }, { question: "Horses", fact: "The number of horses" }] });
  const read = (text: string, item: (id: UnitId) => GivenItem, own = set) => school((items, id) => [...items, item(id)], `\n${text}`, [...COVERS.slice(0, 2), cover("Vets", null, "TicketsYN")], own);
  const table = (low: string, high: string, above = "") => `${above}| Limit | Premium |\n| --- | --- |\n| Low | ${low} |\n| High | ${high} |`;

  it.each([
    ["for the policy", table("£12.50 for each horse", "£40 for the policy"), vets("| Low", "| High")],
    ["with no thing", table("£12.50 for each horse", "£40"), vets("| Low", "| High")],
    ["in one sentence", "- Vets: the low limit costs £12.50 for each horse, and the high limit costs £40 for the policy", vets("- Vets")],
    ["for a longer thing", table("£12.50", "£40", "The vet cover costs this much for each horse box:\n\n"), vets("| Low", "| High")],
  ])("stays aside when one price is %s", (_, text, item) => {
    const got = read(text, item);
    expect(got.aside.map(({ given }) => given.label)).toEqual(["Vets"]);
  });

  it("is for each thing when each price says so", () => {
    const got = read(table("£12.50 for each horse", "£40 per horse"), vets("| Low", "| High"));
    // 4 x 12.50, and 4 x 40
    expect(netsOf(review(got, set, [{ VetLimit: "Low" }, { VetLimit: "High" }]))).toEqual(["450.00", "560.00"]);
    expect(blocksOf(review(got, set), "Vets")).toEqual([]);
  });

  it("asks when the question counts a part of the things only", () => {
    const own: QuestionSet = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => (one.formName === "Horses" ? { ...one, text: "Number of horses that staff ride" } : one)) })) };
    expect(amountLines(review(read(table("£12.50 for each horse", "£40 for each horse"), vets("| Low", "| High"), own), own))).toContain('Vets: the table "Vets", for each "Number of horses that staff ride". The specification says "for each horse".');
  });
});

describe("The words of a count question", () => {
  it("asks nothing when the specification uses each of them for the cover", () => {
    const set: QuestionSet = { ...schoolSet, questionPages: schoolSet.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => (one.formName === "Horses" ? { ...one, text: "How many of the school's own horses will the vets treat?" } : one)) })) };
    const got = school((items, id) => [...items, givenItem("Vets", "flat-premium", [givenCell(id("| Low"), "Low", "12.50", [anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "Horses", fact: "The number of horses" }] })], "\nOwn horses of the school that are treated have a premium for each horse:\n\n| Limit | Premium |\n| --- | --- |\n| Low | £12.50 |", [...COVERS.slice(0, 2), cover("Vets", null, "TicketsYN")], set);
    const found = review(got, set, [{}]);
    expect([netsOf(found), blocksOf(found, "Vets")]).toEqual([["450.00"], []]);
  });
});

describe("The direction of a loading", () => {
  const read = (text: string, value: string, isDiscount: boolean) => school((items, id) => items.map((one) => (one.label === "Alarm" ? { ...one, cells: [givenCell(id("- A fitted"), "Fitted", value, [answers("Fitted")], { isDiscount }), one.cells[1]!] } : one)), undefined, COVERS, schoolSet, (all) => all.replace(/- A fitted[^\n]*/, `- A fitted alarm: ${text}`));
  const FITTED = [{ Yard_StableSI: "200000", Yard_Alarm: "Fitted" }];
  const net = (got: Got) => netsOf(reviewRating({ read: withTax(got.spec), set: schoolSet, edits: [], settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "No", TicketsYN: "No" }, FITTED) }], rules: { levels: [7] } }));

  it.each([["add 5% discount", "5", "380.00"], ["add 10% off", "10", "360.00"]])("is a discount for %s", (text, value, price) => {
    expect(read(text, value, false).wrong).toHaveLength(1);
    const got = read(text, value, true);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    expect(net(got)).toEqual([price]);
  });

  it("asks when two clauses with the number give two directions", () => {
    const got = read("add 5%. With a guard, 5% off", "5", false);
    expect(got.wrong).toEqual([]);
    expect(blocksOf(review(got, schoolSet), "Fitted")).toEqual(["The text does not say if 5 for Fitted makes the premium higher or lower."]);
  });

  it("is still a loading for a plain add", () => {
    expect(net(read("add 5%", "5", false))).toEqual(["420.00"]);
  });

  // The word for a discount is not directly after the number, so code does not decide it.
  it("asks for add 10% no claims discount", () => {
    expect(blocksOf(review(read("add 10% no claims discount", "10", true), schoolSet), "Fitted")).toEqual(["The text does not say if 10 for Fitted makes the premium higher or lower."]);
  });

  it("asks when the text says both, and does not use the title", () => {
    const got = read("a loading of 5% less", "5", true);
    expect(got.wrong).toEqual([]);
    expect(blocksOf(review(got, schoolSet), "Fitted")).toEqual(["The text does not say if 5 for Fitted makes the premium higher or lower."]);
  });
});

describe("The bands of a rate on its own sum", () => {
  const two = (values: [string, string | null] = ["3.00", "1.00"], bands = [band(null, "20000"), band("20000.01", null)], more: Partial<GivenCell> = {}) => (id: UnitId) =>
    rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", { factors: [{ question: "TicketSales", fact: "The sales" }], cells: values.map((value, at) => givenCell(id("- Ticket"), `Slice ${at + 1}`, value, [bands[at]!], at === 1 ? more : {})) });
  const read = (text: string, item: (id: UnitId) => GivenItem = two()) => school((items, id) => items.map((one) => (one.label === "Tickets" ? item(id) : one)), `- Ticket income: ${text}`);
  const idOf = ({ spec }: Got) => spec.items.find(({ label }) => label === "Tickets")!.id;
  const answer = (got: Got, to: "full" | "slices") => changeBands(withTax(got.spec), [], idOf(got), to);

  it.each([
    "£3.00 for each £1,000 up to £20,000 plus £1.00 for each £1,000 over £20,000",
    "£3.00 for each £1,000 up to £20,000, then £1.00 for each £1,000 over £20,000",
    "£3.00 for each £1,000 up to £20,000 and £1.00 for each £1,000 of the excess over £20,000",
    "£3.00 for each £1,000 of the ticket sales up to £20,000, and £1.00 for each £1,000 of the ticket sales above £20,000",
    "£3.00 for each £1,000 up to £20,000. Additional value over £20,000: £1.00 for each £1,000",
    "£3.00 for each £1,000 of ticket sales up to £20,000. Ticket sales above that have a rate of £1.00 for each £1,000",
    "£3.00 for each £1,000 when the sales are up to £20,000, and £1.00 for each £1,000 when they are over £20,000",
  ])("asks for: %s", (text) => {
    const got = read(text);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const [reason, ...others] = blocksOf(review(got, schoolSet), "Tickets");
    expect(others).toEqual([]);
    expect(reason).toContain("Is the rate of a band for the full sum, or only for the part in the band? For a sum of £30,000, the full sum gives £30.00, and the parts give £70.00.");
    expect(reason).toContain(text.split(". ")[0]);
    for (const [to, price] of [["full", "430.00"], ["slices", "470.00"]] as const) {
      const found = review(got, schoolSet, [{ TicketSales: "30000" }], answer(got, to));
      expect([netsOf(found), found.faults, found.notEqual, blocksOf(found, "Tickets")]).toEqual([[price], [], [], []]);
    }
  });

  it("asks for the sum of each property too", () => {
    const text = "£3.00 for each £1,000 up to £20,000 plus £1.00 for each £1,000 over £20,000";
    const got = school((items, id) => [{ ...two()(id), label: "Stables", cover: "Stables", factors: [{ question: "Yard_StableSI", fact: "The value" }] }, ...items.filter(({ basis }) => basis === "minimum" || basis === "fee" || basis === "commission")], `- Ticket income: ${text}`, COVERS.slice(0, 1));
    expect(blocksOf(review(got, schoolSet), "Stables")[0]).toContain("only for the part in the band?");
    const id = got.spec.items.find(({ label }) => label === "Stables")!.id;
    const found = reviewRating({ read: withTax(got.spec), set: schoolSet, edits: changeBands(withTax(got.spec), [], id, "slices"), settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({}, [{ Yard_StableSI: "130000", Yard_Alarm: "None" }, { Yard_StableSI: "30000", Yard_Alarm: "None" }]) }], rules: { levels: [7] } });
    // 20 x 3 + 110 x 1, and 20 x 3 + 10 x 1
    expect(netsOf(found)).toEqual(["240.00"]);
  });

  it("asks nothing when only the first band has a rate, because both answers give the same price", () => {
    const got = read("£3.00 for each £1,000 up to £20,000. Above £20,000, refer to us", two(["3.00", null], undefined, { result: "refer" }));
    expect(blocksOf(review(got, schoolSet), "Tickets")).toEqual([]);
  });

  describe("with a next slice", () => {
    const TEXT = "£3.00 for each £1,000 of the first £20,000, £2.00 for each £1,000 of the next £30,000, and £1.00 for each £1,000 above that";
    const three = (end: string) => (id: UnitId) =>
      rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", { factors: [{ question: "TicketSales", fact: "The sales" }], cells: [["3.00", null, "20000"], ["2.00", "20000.01", end], ["1.00", `${end}.01`, null]].map(([value, from, to], at) => givenCell(id("- Ticket"), `Slice ${at + 1}`, value!, [band(from!, to!)])) });

    it.each(["30000", "50000"])("ends at the end below plus its size, when the model gives the end %s", (end) => {
      const got = read(TEXT, three(end));
      const found = review(got, schoolSet, [{ TicketSales: "60000" }, { TicketSales: "40000" }]);
      expect([got.wrong, found.faults, found.notEqual, blocksOf(found, "Tickets")]).toEqual([[], [], [], []]);
      // 20 x 3 + 30 x 2 + 10 x 1, and 20 x 3 + 20 x 2
      expect(netsOf(found)).toEqual(["530.00", "500.00"]);
    });

    it("asks when the end is another number", () => {
      const got = read(`${TEXT}. We look at £45,000`, three("45000"));
      expect(blocksOf(review(got, schoolSet), "Tickets").some((reason) => reason.includes("only for the part in the band?"))).toBe(true);
    });
  });

  describe("with no charge above", () => {
    it.each([
      ["no charge above that", two(["3.00", null], undefined, { result: "no-change" })],
      ["£0 for each £1,000 above that", two(["3.00", "0"])],
    ])("keeps the premium of the lower slice for: %s", (end, item) => {
      const found = review(read(`£3.00 for each £1,000 of the first £20,000 of the sales, and ${end}`, item), schoolSet, [{ TicketSales: "30000" }, { TicketSales: "10000" }]);
      expect([found.faults, found.notEqual, blocksOf(found, "Slice 2")]).toEqual([[], [], []]);
      expect(netsOf(found)).toEqual(["460.00", "430.00"]);
    });

    it("asks when the model gives the first slice only", () => {
      const got = read("£3.00 for each £1,000 of the first £20,000 of the sales, and no charge above that", (id) => { const item = two()(id); return { ...item, cells: item.cells.slice(0, 1) }; });
      const open = review(got, schoolSet).open.filter(({ kind, label }) => kind === "cell" && label === "Above £20,000");
      expect(open.map(({ reason }) => reason)).toEqual(['The rates are for slices of the sum, and no slice starts above £20,000. The specification says: "Ticket income: £3.00 for each £1,000 of the first £20,000 of the sales, and no charge above that". Type the rate above it, or Refer.']);
    });
  });
});

describe("The rows of a table that a loading counts", () => {
  const setOf = (text: string) => withQuestions({ ...question("Accidents", "TableControl"), text });
  const read = (source: string, table: string, fact = "The number of accidents in the last 3 years") =>
    school((items, id) => [...items, givenItem("Accidents", "loading", [givenCell(id(`- ${source.split(". ")[0]}`), "Two or more", "20", [band("2", null)])], { factors: [{ question: null, fact }] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n- ${source}`, undefined, setOf(table));
  const asked = (source: string, table: string, fact?: string) => {
    const got = read(source, table, fact);
    expect([got.aside, got.wrong, got.spec.items.find(({ label }) => label === "Accidents")?.factors.map((one) => one.question)]).toEqual([[], [], ["Accidents_RowCount"]]);
    // Another check can also ask about a period that the rating does not use.
    return blocksOf(review(got, setOf(table)), "Accidents").filter((reason) => reason.startsWith("Assist counts"));
  };

  it.each([
    ["the specification counts a kind of them", "Fault accidents in the last 3 years: two or more, add 20%", "Accidents (fault and non-fault) in the last 3 years"],
    ["only the specification has a kind", "Fault accidents in the last 3 years: two or more, add 20%", "Accidents in the last 3 years"],
    ["only the table has more kinds", "Accidents in the last 3 years: two or more, add 20%", "Accidents and near misses in the last 3 years"],
    ["the kind comes after the noun", "Accidents by lorry in the last 3 years: two or more, add 20%", "Accidents by lorry, car or van in the last 3 years"],
    ["the source has another period than the model says", "Accidents in the last 5 years: two or more, add 20%", "Accidents in the last 3 years"],
    ["code cannot read the period", "Accidents since the last renewal: two or more, add 20%", "Accidents since the start of the business"],
    ["the table has another thing, and the model adds it to the count", "Accidents in the last 3 years: two or more, add 20%", "Details of each accident or loss in the last 3 years", "The number of accidents or losses in the last 3 years"],
    ["the table does not have each thing", "Accidents or losses in the last 3 years: two or more, add 20%", "Accidents in the last 3 years", "The number of accidents or losses in the last 3 years"],
    ["code can read one of the periods only", "Accidents in the 3 years before the cover starts: two or more, add 20%", "Accidents in the last 3 years"],
  ])("asks when %s", (_, source, table, fact?: string) => {
    const [reason, ...others] = asked(source, table, fact);
    expect(others).toEqual([]);
    expect(reason).toContain(`Assist counts each row of "${table}". The specification says: "`);
    expect(reason).toContain(source.split(":")[0]);
  });

  it.each([
    ["Accidents in the last three years: two or more, add 20%", "Details of each accident in the last 3 years"],
    ["Losses in the last 3 years: two or more, add 20%", "Details of each loss in the last 3 years", "The number of losses in the last 3 years"],
    ["Accidents or losses in the last 3 years: two or more, add 20%", "Details of each accident or loss in the last 3 years", "The number of accidents or losses in the last 3 years"],
    ["Accidents in the last 3 years. Two or more accidents, add 20%", "Accidents in the last 3 years"],
  ])("asks nothing for: %s", (source, table, fact?: string) => {
    expect(asked(source, table, fact)).toEqual([]);
  });
});

describe("A number that the client does not see", () => {
  const isHidden = (set: QuestionSet, name: string, by: string): QuestionSet => ({ ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questionTriggers: [...page.questionTriggers, { action: "Show" as const, targetQuestion: name, rules: [{ testQuestionName: by, testType: "EQUAL" as const, testValue: "Yes" }] }] as typeof page.questionTriggers } : page)) });
  const required = (set: QuestionSet, ...names: string[]): QuestionSet => ({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: names.includes(one.formName ?? "") })) })) });
  const base = required(withQuestions(yesNo("StaffYN")), "Horses", "TicketSales");
  const vets = (set: QuestionSet) => school((items, id) => [...items, givenItem("Vets", "flat-premium", [givenCell(id("Vets cost"), "Vets", "15", [anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "Horses", fact: "The number of horses" }] })], "\nVets cost £15 for each horse.", [...COVERS.slice(0, 2), cover("Vets", null, "TicketsYN")], set);
  const emptyOf = (found: ReturnType<typeof review>) => found.referCells.filter(({ label }) => label.startsWith("No answer")).map((view) => [view.itemLabel, view.state, view.state === "refers" ? view.source.result.rules : []]);
  const test = (name: string, testValue: string) => expect.objectContaining({ question: name, operator: "Equal_To", testValue });

  it("refers a case with the cover and no number", () => {
    const set = isHidden(base, "Horses", "StaffYN");
    expect(emptyOf(review(vets(set), set)).filter(([label]) => label === "Vets")).toEqual([["Vets", "refers", [[test("TicketsYN", "Yes"), test("Horses", "")]]]]);
    const tickets = isHidden(base, "TicketSales", "StaffYN");
    expect(emptyOf(review(school(undefined, undefined, COVERS, tickets), tickets)).filter(([label]) => label === "Tickets")).toEqual([["Tickets", "refers", [[test("TicketsYN", "Yes"), test("TicketSales", "")]]]]);
  });

  it("does so for a question that is not required", () => {
    const set = required(withQuestions(yesNo("StaffYN")), "TicketSales");
    expect(emptyOf(review(vets(set), set)).map(([label]) => label)).toContain("Vets");
  });

  it("does not for a required question that shows with the cover", () => {
    const set = isHidden(base, "Horses", "TicketsYN");
    expect(emptyOf(review(vets(set), set)).filter(([label]) => label === "Vets")).toEqual([]);
  });
});

describe("A cover that only refers", () => {
  it("refers each case when no question chooses it", () => {
    const got = school((items, id) => [...items, givenItem("Boats", "flat-premium", [givenCell(id("- Boats"), "Boats", null, [], { result: "refer" })], { target: "cover", cover: "Boats" })], "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Boats: refer to us", [...COVERS, cover("Boats", null, null)]);
    const found = review(got, schoolSet);
    expect(found.noPrice.filter(({ cover: name }) => name === "Boats")).toMatchObject([{ state: "refers", always: true }]);
    expect(found.open.filter(({ label }) => label === "Each case refers")).toHaveLength(1);
  });
});

// A wrong first reading must not get the same wrong price from the second calculation.
describe("The second reading", () => {
  const bands = (id: UnitId) =>
    rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", { factors: [{ question: "TicketSales", fact: "The sales" }], cells: [givenCell(id("- Ticket"), "Low", "3.00", [band(null, "20000")]), givenCell(id("- Ticket"), "High", "1.00", [band("20000.01", null)])] });
  const priceOf = (text: string, change: (item: RatingItem) => RatingItem) => {
    const { spec } = school((items, id) => items.map((one) => (one.label === "Tickets" ? bands(id) : one)), `- Ticket income: ${text}`);
    const wrong = { ...spec, items: spec.items.map((one) => (one.label === "Tickets" ? change(one) : one)) };
    return netsOf(reviewRating({ read: withTax(wrong), set: schoolSet, edits: [], settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "No", TicketSales: "30000" }) }], rules: { levels: [7] } }));
  };
  const FULL = "£3.00 for each £1,000 when the sales are up to £20,000, and £1.00 for each £1,000 when they are over £20,000";
  const SLICES = "£3.00 for each £1,000 of the first £20,000, and £1.00 for each £1,000 above that";

  it("stops slices that the text does not give, and a full sum in place of slices", () => {
    expect(priceOf(FULL, (item) => ({ ...item, bands: { used: "slices" } }))).toEqual(["Assist has no price for this."]);
    expect(priceOf(SLICES, (item) => ({ ...item, bands: { used: "full" } }))).toEqual(["Assist has no price for this."]);
    expect(priceOf(SLICES, (item) => item)).toEqual(["470.00"]);
  });

  it("stops a price for each thing that the text gives for the policy", () => {
    const { spec } = school((items, id) => [...items, givenItem("Vets", "flat-premium", [givenCell(id("Vets cost"), "Vets", "15", [])], { target: "cover", cover: "Vets" })], "\nVets cost £15 for the policy.", [...COVERS.slice(0, 2), cover("Vets", null, "TicketsYN")]);
    const wrong = { ...spec, items: spec.items.map((one) => (one.label === "Vets" ? { ...one, each: "Horses" } : one)) };
    const net = (read: typeof spec) => netsOf(reviewRating({ read: withTax(read), set: schoolSet, edits: [], settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "No" }) }], rules: { levels: [7] } }));
    expect([net(spec), net(wrong)]).toEqual([["415.00"], ["Assist has no price for this."]]);
  });
});
