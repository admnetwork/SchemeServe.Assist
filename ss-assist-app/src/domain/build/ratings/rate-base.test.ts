import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { AcceptedQuestion } from "../spec-suggest";
import type { RuleSource } from "../rules/record";
import { exampleCases } from "./example-cases";
import type { GivenItem } from "./reply";
import { changeAmount, changeLimits, onlyPart, agree, changeResult, type RatingEdit } from "./edits";
import { amountLine, PRICE_AMOUNTS } from "./rate-base";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The amount that a rate multiplies (slice 12 Part B Task 24). Each text is made up. The hand calculations are in the comments.

const money = (name: string, text: string) => ({ ...question(name, "Money"), text });
function setWith(...own: QuestionSet["questionPages"][number]["questions"]): QuestionSet {
  const base = schoolSet();
  return { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}
const ANY = { answers: null, from: null, to: null };
const LIMIT = money("LessonLimit", "What limit of lessons cover does the school want?");
const GROUP = money("GroupIncome", "Income of the coming year: group lessons");
const PRIVATE = money("PrivateIncome", "Income of the coming year: private lessons on the road");
const rowsOf = (found: ReturnType<typeof review>) => found.open.flatMap(({ item, blocks, amounts = [] }) => (item === PRICE_AMOUNTS && blocks ? amounts : []));
const linesOf = (found: ReturnType<typeof review>) => rowsOf(found).map(amountLine);
const PARTS = '0.50% of "Income of the coming year: group lessons" plus 1.20% of "Income of the coming year: private lessons on the road"';

describe("Rates of one cover, each with a question for its amount", () => {
  const set = setWith(LIMIT, GROUP, PRIVATE);
  const TABLE = "| Kind of lesson | Percentage of income |\n| --- | --- |\n| Group lessons | 0.50% |\n| Private lessons, on the road | 1.20% |";
  const LINES = "- Group lessons cost 0.50% of the income\n- On top, private lessons cost 1.20% of the income";
  const lessons = (text: string, starts: [string, string], second = "PrivateIncome", own = set) => readOf(`# Riding School Scheme\n\n## 1. Lesson premiums\n\n${text}\n\n## 2. Premiums\n\n- Previous claims: 10% loading on lessons\n`, own, (id) => ({
    covers: [cover("Lessons", null, "TicketsYN"), cover("Lessons", "LessonLimit", null)],
    items: [
      ...([["Rate for group lessons", starts[0], "0.50", "GroupIncome"], ["Rate for private lessons", starts[1], "1.20", second]] as const).map(([name, start, value, amount]) =>
        givenItem(name, "percent-of-sum-insured", [givenCell(id(start), "Yes", value, [answers("Yes"), ANY]), givenCell(id(start), "No", null, [answers("No"), ANY], { result: "no-change" })], { target: "cover", cover: "Lessons", factors: [{ question: "SaddlesYN", fact: "A" }, { question: amount, fact: "B" }] })),
      givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Lessons"], factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
    ],
  }));
  const cases = [caseOf({ GroupIncome: "10000", PrivateIncome: "5000", LessonLimit: "9000000" }), caseOf({ GroupIncome: "10000", PrivateIncome: "5000", LessonLimit: "9000000", ClaimsYN: "Yes" })];

  it("adds the rows of a table, each on its own amount, and never uses the limit", () => {
    const got = lessons(TABLE, ["| Group", "| Private"]);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    expect(got.spec.covers.map(({ name, sumInsured, partOf }) => [name, sumInsured, partOf])).toEqual([["Lessons: Group lessons", "GroupIncome", "Lessons"], ["Lessons: Private lessons, on the road", "PrivateIncome", "Lessons"]]);
    const found = review(cases, got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 10,000 x 0.5% + 5,000 x 1.2% = 110. With the loading: 121.
    expect(netsOf(found)).toEqual(["110.00", "121.00"]);
    expect(found.open.filter(({ item }) => item === PRICE_AMOUNTS)).toHaveLength(1);
    expect(linesOf(found)).toEqual([`Lessons: ${PARTS}. These add up.`]);
  });

  it("asks if two rates in different texts add", () => {
    const found = review(cases, lessons(LINES, ["- Group", "- On top"]), undefined, set);
    expect(netsOf(found)).toEqual(["110.00", "121.00"]);
    expect(linesOf(found)).toEqual([`Lessons: ${PARTS}. These add up. The rates are in different texts, and each loading changes each of them.`]);
  });

  it("asks about the limit when the two rates have one amount", () => {
    const found = review(cases, lessons(TABLE, ["| Group", "| Private"], "GroupIncome"), undefined, set);
    expect(linesOf(found)).toEqual(['Lessons: 0.50% of "What limit of lessons cover does the school want?". The specification says "income".']);
  });
});

describe("The thing that the text gives the rate for", () => {
  const TAKINGS = money("Takings", "Takings of the cafe in one year");
  const set = setWith(TAKINGS, money("CafeLimit", "The most that the insurer pays for the cafe"));
  const cafe = (text: string, start: string, sum: string, basis: GivenItem["basis"] = "percent-of-sum-insured", value = "0.40") =>
    readOf(`# Riding School Scheme\n\n## 1. Premiums\n\n${text}\n`, set, (id: UnitId) => ({ covers: [cover("Cafe", sum, "TicketsYN")], items: [rate("Cafe", basis, id(start), value)] }));
  const reasonOf = (...given: Parameters<typeof cafe>) => rowsOf(review([], cafe(...given), undefined, set)).map(({ reason }) => reason);

  it.each<[string, string, string, GivenItem["basis"]?, string?]>([
    ["- The cafe: 0.40% of the takings of the year", "- The cafe", "the takings of the year"],
    ["- The cafe: £4.00 for each £1,000 of takings", "- The cafe", "takings", "rate-per-1000", "4.00"],
    ["| Place | Percentage of takings |\n| --- | --- |\n| The cafe | 0.40% |", "| The cafe", "takings"],
    ["The premium is a percentage of the takings for the year:\n\n- The cafe: 0.40%", "- The cafe", "the takings for the year"],
  ])("is the reason when the question does not have it: %s", (text, start, thing, basis, value) => {
    expect(reasonOf(text, start, "CafeLimit", basis, value)).toEqual([`The specification says "${thing}".`]);
    expect(reasonOf(text, start, "Takings", basis, value)).toEqual([undefined]);
  });

  it("is in the list also when nothing is doubtful", () => {
    expect(linesOf(review([], cafe("- The cafe: 0.40%", "- The cafe", "CafeLimit"), undefined, setWith(money("CafeLimit", "The most that the insurer pays for the cafe"))))).toEqual(['Cafe: 0.40% of "The most that the insurer pays for the cafe".']);
  });

  const rule = (operator: "Greater_Than" | "Less_Than"): RuleSource => ({
    reference: null,
    result: { unitId: "limit", kind: "refer", reason: "Look at it", authorityLevel: 1, endorsement: null, untested: null, untestedKinds: [], rules: [[{ measure: "answer", question: "Takings", column: null, operator, testValue: "5000" }]] },
  });
  it("has a reason for a limit in a rule, and for a question that Assist suggested", () => {
    const got = cafe("- The cafe: 0.40% of the takings", "- The cafe", "Takings");
    const reason = (more: Parameters<typeof review>[4]) => rowsOf(review([], got, undefined, set, more)).map((one) => one.reason);
    expect(reason({ accepted: [rule("Greater_Than")] })).toEqual(["A rule has a limit on this amount."]);
    expect(reason({ accepted: [rule("Less_Than")] })).toEqual([undefined]);
    const added: AcceptedQuestion = { id: "s1", sectionId: "4", quote: "The most is £5,000", text: "Takings", name: "Takings", table: null, page: null };
    expect(reason({ accepted: [rule("Greater_Than")], required: { optional: [], choices: [], added: [added] } })).toEqual(["Assist added this question for a rule, so it can be a limit."]);
  });
});

describe("The question about the amounts", () => {
  const OPEN = money("OpenHay", "Hay in the open");
  const ALL = money("AllHay", "Hay at the yard");
  const set = setWith(OPEN, ALL);
  const { spec } = readOf("# Riding School Scheme\n\n## 1. Premiums\n\n- Saddles: 0.50% of the saddles\n- Hay: 0.50% of the hay\n- Vets: £15 for each horse\n", set, (id) => ({
    covers: [cover("Saddles", "SaddleValue", "SaddlesYN"), cover("Hay", "OpenHay", null), cover("Vets", null, "TicketsYN")],
    items: [rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"), rate("Hay", "percent-of-sum-insured", id("- Hay"), "0.50"), rate("Vets", "flat-premium", id("- Vets"), "15", { factors: [{ question: "Horses", fact: "The horses" }], cells: [givenCell(id("- Vets"), "Vets", "15", [ANY])] })],
  }));
  const read = withTax(spec);
  const base = changeResult(read, [], "ipt", 0, { state: "built", value: "12" });
  const reviewWith = (edits: readonly RatingEdit[]) => reviewRating({ read, set, edits, settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddleValue: "8000", OpenHay: "1000", AllHay: "50000" }) }], rules: { levels: [7] } });
  const question = (edits: readonly RatingEdit[]) => { const found = reviewWith(edits); return found.open.find(({ item }) => item === PRICE_AMOUNTS); };
  const yes = (edits: readonly RatingEdit[]) => { const one = question(edits)!; return agree(edits, one.item, one.agreeTo!, one.label); };
  const hay = rowsOf(reviewWith(base))[0]!.parts[0]!;

  it("has the doubtful row first, and the count of the horses", () => {
    expect(linesOf(reviewWith(base))).toEqual(['Hay: 0.50% of "Hay in the open". "Hay at the yard" can also be the amount.', expect.stringMatching(/^Saddles: 0\.50% of /), 'Vets: £15 for each "Number of horses".']);
    expect(hay.choices[0]).toEqual({ question: "AllHay", text: "Hay at the yard" });
    // 8,000 x 0.5% = 40, 1,000 x 0.5% = 5, and 4 x 15 = 60.
    expect(netsOf(reviewWith(base))).toEqual(["105.00"]);
  });

  it("opens again after a new amount, and not after a new price", () => {
    const agreed = yes(base);
    expect(question(agreed)).toBeUndefined();
    const priced = changeResult(read, agreed, read.items.find(({ label }) => label === "Hay")!.id, 0, { state: "built", value: "0.90" });
    expect(question(priced)).toBeUndefined();
    const changed = changeAmount(read, agreed, hay, "AllHay");
    const found = reviewWith(changed);
    // The hay is 50,000 x 0.5% = 250.
    expect([netsOf(found), found.faults, found.notEqual]).toEqual([["350.00"], [], []]);
    const row = rowsOf(found).find((one) => one.cover === "Hay")!;
    expect([row.parts[0]!.question, row.undo]).toEqual(["AllHay", [found.places.find(({ edit }) => edit.kind === "amount")!.key]]);
    expect(question(yes(changed))).toBeUndefined();
    expect(changeAmount(read, changed, hay, "OpenHay")).toEqual(agreed);
  });

  it("changes the count", () => {
    const vets = rowsOf(reviewWith(base)).find((one) => one.cover === "Vets")!.parts[0]!;
    expect(vets.kind).toBe("count");
    expect(vets.choices.map((one) => one.question)).not.toContain("Horses");
  });

  it("gives an example the same number for its new amount", () => {
    const edits = changeAmount(read, base, hay, "AllHay");
    const cases = exampleCases(read, set);
    const found = reviewRating({ read, set, edits, settings: RATING_SETTINGS, cases, rules: { levels: [7] } });
    expect(found.examples.map(({ now }) => now.reasons)).toEqual(cases.map(() => []));
  });
});

describe("A new amount for a rate with a limit above it", () => {
  const set = setWith(money("CafeLimit", "Limit of cafe liability"), money("Takings", "Takings of the cafe in one year"));
  const cafe = (text: string, starts: [string, string]) => {
    const { spec } = readOf(`# Riding School Scheme\n\n## 1. Premiums\n\n${text}\n`, set, (id) => ({
      covers: [cover("Cafe", "CafeLimit", null)],
      items: [rate("Cafe", "percent-of-sum-insured", id(starts[0]), "0.50", {
        factors: [{ question: "CafeLimit", fact: "The limit" }],
        cells: [givenCell(id(starts[0]), "Up to £50,000", "0.50", [{ answers: null, from: null, to: "50000" }]), givenCell(id(starts[1]), "Over £50,000", null, [{ answers: null, from: "50000.01", to: null }], { result: "refer" })],
      })],
    }));
    const read = withTax(spec);
    const base = changeResult(read, [], "ipt", 0, { state: "built", value: "12" });
    const cases = [["10000", "200000"], ["900000", "20000"]].map(([CafeLimit, Takings], index) => ({ id: String(index), label: "", priced: caseOf({ CafeLimit: CafeLimit!, Takings: Takings! }) }));
    return { edits: changeAmount(read, base, { kind: "amount", item: "Cafe" }, "Takings"), look: (edits: RatingEdit[]) => reviewRating({ read, set, edits, settings: RATING_SETTINGS, cases, rules: { levels: [7] } }) };
  };
  const pricesOf = (found: ReturnType<typeof review>) => found.examples.map(({ now }) => (now.reasons.length > 0 ? "refers" : "amounts" in now ? now.amounts.net : "none"));
  const testsOf = (found: ReturnType<typeof review>) => ["Takings", "CafeLimit"].map((name) => JSON.stringify(found.referCells).includes(name));

  it("moves the limits with the amount, and says so", () => {
    const { edits, look } = cafe("- Up to £50,000 of takings: 0.50% of the takings\n- Over £50,000 of takings: Refer", ["- Up to", "- Over"]);
    const found = look(edits);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 20,000 x 0.5% = 100.
    expect(pricesOf(found)).toEqual(["refers", "100.00"]);
    expect(testsOf(found)).toEqual([true, false]);
    expect(linesOf(found)[0]).toContain('The limits of the rate are on "Takings of the cafe in one year".');
  });

  it("keeps the limits on the question before the change when the person says so", () => {
    const { edits, look } = cafe("| Limit of cafe liability | Percentage of takings |\n| --- | --- |\n| Up to £50,000 | 0.50% |\n| Over £50,000 | Refer |", ["| Up to", "| Over"]);
    const moved = rowsOf(look(edits))[0]!;
    const found = look(changeLimits(edits, "Cafe", true));
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 200,000 x 0.5% = 1,000.
    expect(pricesOf(found)).toEqual(["1000.00", "refers"]);
    expect(testsOf(found)).toEqual([false, true]);
    const [row] = rowsOf(found);
    expect(amountLine(row!)).toContain('The limits of the rate are on "Limit of cafe liability".');
    // Each choice needs its own answer.
    expect(row!.key).not.toBe(moved.key);
    expect(rowsOf(look(changeLimits(changeLimits(edits, "Cafe", true), "Cafe", false)))[0]!.key).toBe(moved.key);
  });
});

describe("Two amounts that are alternatives", () => {
  const set = setWith(money("NewValue", "Replacement value of the tack"), money("OldValue", "Market value of the tack"));
  const { spec } = readOf("# Riding School Scheme\n\n## 1. Premiums\n\n| Tack | Rate |\n| --- | --- |\n| Market value | 0.50% |\n| Replacement value | 0.80% |\n\n- Previous claims: 10% loading on tack\n", set, (id) => ({
    covers: [cover("Tack", null, null)],
    items: [
      ...([["| Market", "0.50", "OldValue"], ["| Replacement", "0.80", "NewValue"]] as const).map(([start, value, amount]) => givenItem(`Tack ${amount}`, "percent-of-sum-insured", [givenCell(id(start), amount, value, [ANY])], { target: "cover", cover: "Tack", factors: [{ question: amount, fact: "The value" }] })),
      givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Tack"], factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
    ],
  }));
  const read = withTax(spec);
  const base = changeResult(read, [], "ipt", 0, { state: "built", value: "12" });
  const reviewWith = (edits: readonly RatingEdit[]) => reviewRating({ read, set, edits, settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ OldValue: "80000", NewValue: "100000", ClaimsYN: "Yes" }) }], rules: { levels: [7] } });

  it("add up until the person uses only one of them", () => {
    // 80,000 x 0.5% + 100,000 x 0.8% = 1,200, x 1.1.
    expect(netsOf(reviewWith(base))).toEqual(["1320.00"]);
    const [row] = rowsOf(reviewWith(base));
    expect(row?.reason).toMatch(/^These add up\./);
    const found = reviewWith(onlyPart(read, base, row!.cover, row!.parts[1]!.item));
    expect([netsOf(found), found.faults, found.notEqual]).toEqual([["880.00"], [], []]);
    expect(rowsOf(found).map(({ parts, undo }) => [parts.map(({ question }) => question), undo.length])).toEqual([[["NewValue"], 1]]);
  });
});
