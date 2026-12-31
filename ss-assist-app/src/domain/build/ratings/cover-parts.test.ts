import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { list, readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, COVERS, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { GivenItem } from "./reply";

// A rate for each kind of a thing with an amount for each kind, and a cover with the rate of another cover (slice 12 Part B Task 24). Each
// text is made up. The hand calculations are in the comments.

const money = (name: string, text: string) => ({ ...question(name, "Money"), text });
function setWith(...own: QuestionSet["questionPages"][number]["questions"]): QuestionSet {
  const base = schoolSet();
  return { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}
const GROUP = money("GroupIncome", "Income of the coming year: group lessons");
const PRIVATE = money("PrivateIncome", "Income of the coming year: private lessons on the road");
const LESSONS = `# Riding School Scheme

## 1. Lessons

| Kind of lesson | Percentage of the income |
| --- | --- |
| Group lessons | 0.50% |
| Private lessons, on the road | 1.20% |

The least we charge for lessons is £40.

## 2. Premiums

- Previous claims: 10% loading on lessons
`;
const byKind = (id: UnitId): GivenItem => givenItem("Lessons", "percent-of-sum-insured", [["| Group", "0.50"], ["| Private", "1.20"]].map(([row, value]) => givenCell(id(row!), row!, value!, [{ answers: null, from: null, to: null }])), { target: "cover", cover: "Lessons", factors: [{ question: null, fact: "The kind of lesson" }] });
const claims = (id: UnitId): GivenItem => givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Lessons"], factors: [{ question: "ClaimsYN", fact: "Claims" }] });
const lessons = (set: QuestionSet, sum: string | null = null) => readOf(LESSONS, set, (id) => ({
  covers: [cover("Lessons", sum, "TicketsYN")],
  items: [byKind(id), givenItem("Least for lessons", "minimum", [givenCell(id("The least"), "Least", "40")], { target: "cover", cover: "Lessons" }), claims(id)],
}));

describe("A rate for each kind, with an amount for each kind", () => {
  const set = setWith(GROUP, PRIVATE);

  it.each([null, "Discipline"])("gives each row its own amount, and keeps the loading of the cover: %s", (sum) => {
    const got = lessons(set, sum);
    expect(got.wrong).toEqual([]);
    expect(got.spec.covers.map(({ name, sumInsured, partOf }) => [name, sumInsured, partOf])).toEqual([["Lessons: Group lessons", "GroupIncome", "Lessons"], ["Lessons: Private lessons, on the road", "PrivateIncome", "Lessons"]]);
    expect(got.spec.noPrice).toBeUndefined();
    const own = { SaddlesYN: "No", GroupIncome: "10000", PrivateIncome: "5000" };
    const found = review([caseOf(own), caseOf({ ...own, ClaimsYN: "Yes" }), caseOf({ ...own, PrivateIncome: "0" })], got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 10,000 x 0.5% + 5,000 x 1.2% = 110. With the loading: 121. With group lessons only: 50.
    expect(netsOf(found)).toEqual(["110.00", "121.00", "50.00"]);
    const reasons = found.open.filter(({ blocks }) => blocks).map(({ reason }) => reason);
    expect(reasons).toContainEqual(expect.stringMatching(/£40\."\. The price of Lessons does not have it\.$/));
    expect(found.open.filter(({ reason }) => reason.includes("the same choice"))).toEqual([]);
  });

  it("asks when the questions are different in more than the kind", () => {
    const own = setWith(GROUP, money("PrivateIncome", "Income of last year: private lessons on the road"));
    const found = review([], lessons(own), undefined, own);
    expect(found.open.filter(({ does }) => does === "Use this amount").map(({ reason, blocks }) => [reason, blocks])).toEqual([
      ['The specification gives a rate for "Group lessons". The rating multiplies it by the answer of "Income of the coming year: group lessons". Say if it is the same amount.', true],
      ['The specification gives a rate for "Private lessons, on the road". The rating multiplies it by the answer of "Income of last year: private lessons on the road". Say if it is the same amount.', true],
    ]);
  });

  it.each<[string, QuestionSet]>([
    ["one row has no amount", setWith(GROUP)],
    ["one row has two amounts", setWith(GROUP, PRIVATE, money("OldGroup", "Income of last year: group lessons"))],
  ])("refers when %s", (_, own) => {
    const got = lessons(own);
    expect(got.spec.covers).toEqual([]);
    expect(got.spec.noPrice?.map(({ name }) => name)).toEqual(["Lessons"]);
    expect(got.aside.flatMap(({ reasons }) => reasons)).toContain("No question asks this: The kind of lesson");
  });
});

describe("A cover with the rate of another cover", () => {
  const set = setWith(money("LostIncome", "Income in one year"), list("Months", "6 months", "12 months", "24 months"));
  const read = (sentence: string) => readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n- Saddles: 0.50% of the value of the saddles\n\n## 2. Lost income rates\n\n${sentence}\n\n| Period | Factor |\n| --- | --- |\n| 6 months | 80% |\n| 12 months | 100% |\n| 24 months | 115% |\n`, set, (id) => ({
    covers: [COVERS[1]!, cover("Lost income", "LostIncome", "TicketsYN")],
    items: [
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
      givenItem("Period", "loading", [["6 months", "80"], ["12 months", "100"], ["24 months", "115"]].map(([period, value]) => givenCell(id(`| ${period}`), period!, value!, [answers(period!)])), { covers: ["Lost income"], factors: [{ question: "Months", fact: "The period" }] }),
    ],
  }));

  it("gets that rate on its own amount, with a factor for the period, and asks", () => {
    const got = read("You take the saddles rate and charge it on the income of one year.");
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const own = { SaddleValue: "8000", LostIncome: "50000" };
    const found = review([caseOf({ ...own, Months: "6 months" }), caseOf({ ...own, Months: "12 months" }), caseOf({ ...own, Months: "24 months" })], got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // The saddles are 40. The income is 50,000 x 0.5% = 250, x 0.80 = 200, and x 1.15 = 287.50.
    expect(netsOf(found)).toEqual(["240.00", "290.00", "327.50"]);
    expect(found.open.filter(({ does }) => does === "Use this rate").map(({ reason, blocks }) => [reason, blocks])).toEqual([['The specification says: "You take the saddles rate and charge it on the income of one year". The rating uses the rate of Saddles on the answer of "Income in one year". Say if this is correct.', true]]);
  });

  it.each(["We charge for the income of one year.", "This does not use the saddles rate."])("has no price when the text does not name one: %s", (sentence) => {
    const got = read(sentence);
    expect(got.spec.noPrice?.map(({ name }) => name)).toEqual(["Lost income"]);
  });
});
